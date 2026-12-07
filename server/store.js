'use strict';

const crypto = require('crypto');
const { hashPassword, verifyPassword, hashToken, generateApiToken } = require('./auth');

const LISTS = new Set(['inbox', 'working', 'backlog', 'waiting', 'done']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HISTORY_COALESCE_MS = 45 * 1000;
const COALESCABLE_FIELDS = new Set(['title', 'note', 'waitingFor', 'subtasks']);

function parseJsonCol(v) {
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return {}; }
  }
  return v || {};
}

function stableSubtasks(subs) {
  return (subs || []).map((s) => ({
    id: s.id,
    title: s.title || '',
    done: !!s.done,
    note: s.note || '',
  }));
}

function isTextOnlySubtaskChange(oldSubs, newSubs) {
  const a = stableSubtasks(oldSubs);
  const b = stableSubtasks(newSubs);
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].done !== b[i].done) return false;
  }
  return true;
}

function diffSnapshots(oldSnap, newSnap) {
  const changes = {};
  if (!oldSnap || !newSnap) return changes;

  const scalarKeys = ['title', 'list', 'done', 'completedAt', 'waitingFor', 'due', 'priority', 'note'];
  for (const k of scalarKeys) {
    const a = oldSnap[k] ?? null;
    const b = newSnap[k] ?? null;
    if (a !== b) changes[k] = { old: a, new: b };
  }

  const oldTags = oldSnap.tags || [];
  const newTags = newSnap.tags || [];
  if (JSON.stringify(oldTags) !== JSON.stringify(newTags)) {
    changes.tags = { old: oldTags, new: newTags };
  }

  const oldSubs = stableSubtasks(oldSnap.subtasks);
  const newSubs = stableSubtasks(newSnap.subtasks);
  if (JSON.stringify(oldSubs) !== JSON.stringify(newSubs)) {
    changes.subtasks = { old: oldSubs, new: newSubs };
  }

  const oldWork = { workDays: oldSnap.workDays || [], workHours: oldSnap.workHours || {} };
  const newWork = { workDays: newSnap.workDays || [], workHours: newSnap.workHours || {} };
  if (JSON.stringify(oldWork) !== JSON.stringify(newWork)) {
    changes.work = { old: oldWork, new: newWork };
  }

  return changes;
}

function uid(prefix = 't') {
  return prefix + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

function normTags(tags) {
  if (!tags) return [];
  const arr = Array.isArray(tags) ? tags : String(tags).split(',');
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const t = String(item || '').trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

function clampHours(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(24, Math.round(n * 4) / 4));
}

function clampPriority(val) {
  // Skala 1–5, gespiegelte Bedeutung: P1 = kritisch ... P5 = niedrig; Default P5.
  // Legacy-Werte (>5, alte Skala 0–10) werden semantisch korrekt überführt:
  // 6→3, 7→2, 8→2, 9→1, 10→1 (alte „hoch“ → neue „kritisch“).
  const n = Math.round(Number(val));
  if (!Number.isFinite(n) || n < 1) return 5;
  if (n > 5) return Math.max(1, Math.min(5, 6 - Math.round(n / 2)));
  return n;
}

function isCoalescableChangeSet(changes) {
  const keys = Object.keys(changes);
  if (!keys.length) return false;
  for (const k of keys) {
    if (!COALESCABLE_FIELDS.has(k)) return false;
    if (k === 'subtasks' && !isTextOnlySubtaskChange(changes.subtasks.old, changes.subtasks.new)) {
      return false;
    }
  }
  return true;
}

function createStore(db) {
  async function ensureTag(q, userId, rawTag) {
    const clean = String(rawTag || '').trim();
    if (!clean) return null;
    const existing = await q.query(
      'SELECT name FROM tags WHERE user_id = $1 AND LOWER(name) = LOWER($2)',
      [userId, clean]
    );
    if (existing.rows.length > 0) return existing.rows[0].name;
    await q.query(
      'INSERT INTO tags (user_id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [userId, clean]
    );
    return clean;
  }

  /* ---------- Users & Tokens ---------- */
  async function countUsers() {
    const r = await db.query('SELECT COUNT(*)::int AS cnt FROM users');
    return Number(r.rows[0]?.cnt || 0);
  }

  async function createUser({ username, displayName = '', password, authSource = 'local' }) {
    const uname = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,64}$/.test(uname)) {
      throw new Error('Benutzername ungültig (2–64 Zeichen: a-z, 0-9, ., _, -)');
    }
    const existing = await getUserByUsername(uname);
    if (existing) throw new Error(`Benutzer "${uname}" existiert bereits`);

    const pwHash = password ? hashPassword(password) : null;
    const id = uid('u');
    const now = new Date().toISOString();
    await db.query(
      `INSERT INTO users (id, username, display_name, password_hash, auth_source, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, TRUE, $6)`,
      [id, uname, String(displayName || uname).trim(), pwHash, authSource, now]
    );
    return getUserById(id);
  }

  async function getUserById(id) {
    const r = await db.query(
      'SELECT id, username, display_name, auth_source, is_active, created_at FROM users WHERE id = $1',
      [id]
    );
    return r.rows[0] || null;
  }

  async function getUserByUsername(username) {
    const r = await db.query(
      'SELECT id, username, display_name, password_hash, auth_source, is_active, created_at FROM users WHERE LOWER(username) = LOWER($1)',
      [String(username || '').trim()]
    );
    return r.rows[0] || null;
  }

  async function verifyUserCredentials(username, password) {
    const user = await getUserByUsername(username);
    if (!user || !user.is_active || !user.password_hash) return null;
    if (!verifyPassword(password, user.password_hash)) return null;
    return {
      id: user.id,
      username: user.username,
      display_name: user.display_name,
      auth_source: user.auth_source,
      is_active: user.is_active,
      created_at: user.created_at,
    };
  }

  async function changeUserPassword(userId, oldPassword, newPassword) {
    const r = await db.query('SELECT id, password_hash FROM users WHERE id = $1', [userId]);
    const row = r.rows[0];
    if (!row) throw new Error('Benutzer nicht gefunden');
    if (row.password_hash && !verifyPassword(oldPassword, row.password_hash)) {
      throw new Error('Aktuelles Passwort ist falsch');
    }
    const nextHash = hashPassword(newPassword);
    await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [nextHash, userId]);
    return true;
  }

  async function createApiToken(userId, label = 'MCP') {
    const id = uid('tok');
    const raw = generateApiToken();
    const tokenHash = hashToken(raw);
    const now = new Date().toISOString();
    await db.query(
      'INSERT INTO api_tokens (id, user_id, token_hash, label, created_at) VALUES ($1, $2, $3, $4, $5)',
      [id, userId, tokenHash, String(label || 'MCP').trim().slice(0, 80), now]
    );
    return { id, label: String(label || 'MCP').trim().slice(0, 80), token: raw, createdAt: now };
  }

  async function listApiTokens(userId) {
    const r = await db.query(
      'SELECT id, label, created_at, last_used_at FROM api_tokens WHERE user_id = $1 ORDER BY created_at DESC',
      [userId]
    );
    return r.rows.map((x) => ({
      id: x.id,
      label: x.label,
      createdAt: x.created_at,
      lastUsedAt: x.last_used_at,
    }));
  }

  async function deleteApiToken(userId, tokenId) {
    const r = await db.query('DELETE FROM api_tokens WHERE id = $1 AND user_id = $2', [tokenId, userId]);
    return r.rowCount > 0;
  }

  async function getUserByTokenHash(tokenHash) {
    const r = await db.query(
      `SELECT u.id, u.username, u.display_name, u.auth_source, u.is_active, u.created_at, t.id AS token_id
       FROM api_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = $1`,
      [tokenHash]
    );
    if (!r.rows[0]) return null;
    const row = r.rows[0];
    // Best effort last_used_at update
    db.query('UPDATE api_tokens SET last_used_at = $1 WHERE id = $2', [new Date().toISOString(), row.token_id]).catch(() => {});
    return {
      id: row.id,
      username: row.username,
      display_name: row.display_name,
      auth_source: row.auth_source,
      is_active: row.is_active,
      created_at: row.created_at,
    };
  }

  /* ---------- Full State Assembly ---------- */
  async function getState(userId) {
    const [tasksR, subsR, commentsR, workR, taskTagsR, daysR, extrasR, tagsR] = await Promise.all([
      db.query('SELECT * FROM tasks WHERE user_id = $1 ORDER BY created_at DESC, id DESC', [userId]),
      db.query('SELECT * FROM subtasks WHERE user_id = $1 ORDER BY position ASC, id ASC', [userId]),
      db.query('SELECT * FROM comments WHERE user_id = $1 ORDER BY created_at ASC, id ASC', [userId]),
      db.query('SELECT task_id, work_date, hours FROM work_logs WHERE user_id = $1 ORDER BY work_date ASC', [userId]),
      db.query('SELECT task_id, tag_name FROM task_tags WHERE user_id = $1 ORDER BY tag_name ASC', [userId]),
      db.query('SELECT work_date, notes FROM days WHERE user_id = $1', [userId]),
      db.query('SELECT id, work_date, title, hours FROM day_extras WHERE user_id = $1 ORDER BY created_at ASC, id ASC', [userId]),
      db.query('SELECT name FROM tags WHERE user_id = $1 ORDER BY name ASC', [userId]),
    ]);

    const taskMap = new Map();
    const tasks = [];
    for (const row of tasksR.rows) {
      const t = {
        id: row.id,
        title: row.title || '',
        list: row.list || 'inbox',
        done: !!row.done,
        createdAt: row.created_at,
        completedAt: row.completed_at || null,
        waitingFor: row.waiting_for || '',
        due: row.due || '',
        note: row.note || '',
        priority: Number(row.priority) || 5,
        prevList: row.prev_list || undefined,
        tags: [],
        workDays: [],
      };
      taskMap.set(t.id, t);
      tasks.push(t);
    }

    for (const s of subsR.rows) {
      const t = taskMap.get(s.task_id);
      if (!t) continue;
      if (!t.subtasks) t.subtasks = [];
      t.subtasks.push({
        id: s.id,
        title: s.title || '',
        done: !!s.done,
        note: s.note || '',
      });
    }

    for (const c of commentsR.rows) {
      const t = taskMap.get(c.task_id);
      if (!t) continue;
      if (!t.comments) t.comments = [];
      t.comments.push({
        id: c.id,
        text: c.text,
        createdAt: c.created_at,
      });
    }

    for (const w of workR.rows) {
      const t = taskMap.get(w.task_id);
      if (!t) continue;
      if (!t.workDays.includes(w.work_date)) t.workDays.push(w.work_date);
      const hrs = Number(w.hours || 0);
      if (hrs > 0) {
        if (!t.workHours) t.workHours = {};
        t.workHours[w.work_date] = hrs;
      }
    }

    for (const tt of taskTagsR.rows) {
      const t = taskMap.get(tt.task_id);
      if (!t) continue;
      t.tags.push(tt.tag_name);
    }

    const days = {};
    for (const d of daysR.rows) {
      days[d.work_date] = { notes: d.notes || '' };
    }
    for (const ex of extrasR.rows) {
      if (!days[ex.work_date]) days[ex.work_date] = { notes: '' };
      if (!days[ex.work_date].extras) days[ex.work_date].extras = [];
      days[ex.work_date].extras.push({
        id: ex.id,
        title: ex.title || '',
        hours: Number(ex.hours || 0),
      });
    }

    const tags = tagsR.rows.map((r) => r.name);
    return { tasks, days, tags };
  }

  /* ---------- History Helpers ---------- */
  async function buildTaskSnapshotTx(tx, userId, taskId) {
    const tR = await tx.query('SELECT * FROM tasks WHERE id = $1 AND user_id = $2', [taskId, userId]);
    const row = tR.rows[0];
    if (!row) return null;

    const [subsR, workR, tagsR] = await Promise.all([
      tx.query('SELECT id, title, done, note FROM subtasks WHERE task_id = $1 AND user_id = $2 ORDER BY position ASC, id ASC', [taskId, userId]),
      tx.query('SELECT work_date, hours FROM work_logs WHERE task_id = $1 AND user_id = $2 ORDER BY work_date ASC', [taskId, userId]),
      tx.query('SELECT tag_name FROM task_tags WHERE task_id = $1 AND user_id = $2 ORDER BY tag_name ASC', [taskId, userId]),
    ]);

    const workDays = [];
    const workHours = {};
    for (const w of workR.rows) {
      workDays.push(w.work_date);
      const h = Number(w.hours || 0);
      if (h > 0) workHours[w.work_date] = h;
    }

    const snap = {
      id: row.id,
      title: row.title || '',
      list: row.list || 'inbox',
      done: !!row.done,
      createdAt: row.created_at,
      completedAt: row.completed_at || null,
      waitingFor: row.waiting_for || '',
      due: row.due || '',
      note: row.note || '',
      priority: Number(row.priority) || 5,
      prevList: row.prev_list || null,
      tags: tagsR.rows.map((r) => r.tag_name),
      subtasks: subsR.rows.map((s) => ({
        id: s.id,
        title: s.title || '',
        done: !!s.done,
        note: s.note || '',
      })),
      workDays,
      workHours,
    };
    return snap;
  }


  async function recordHistoryTx(tx, { userId, taskId, actor = 'system', action, oldSnap, newSnap }) {
    let changes;
    let snapshot;
    if (action === 'create') {
      snapshot = newSnap;
      changes = { created: { old: null, new: newSnap.title || '(ohne Titel)' } };
    } else if (action === 'delete') {
      snapshot = oldSnap;
      changes = { deleted: { old: oldSnap.title || '(ohne Titel)', new: null } };
    } else if (action === 'restore') {
      snapshot = newSnap;
      changes = { restored: { old: oldSnap ? (oldSnap.title || '(gelöscht)') : '(gelöscht)', new: newSnap.title || '(ohne Titel)' } };
    } else {
      snapshot = newSnap;
      changes = diffSnapshots(oldSnap, newSnap);
      if (Object.keys(changes).length === 0) return;
    }

    const now = new Date().toISOString();
    const latestR = await tx.query(
      'SELECT id, rev, changed_at, actor, action, changes FROM task_history WHERE user_id = $1 AND task_id = $2 ORDER BY rev DESC LIMIT 1',
      [userId, taskId]
    );
    const latest = latestR.rows[0];

    if (
      latest &&
      action === 'update' &&
      latest.action === 'update' &&
      latest.actor === actor &&
      (Date.now() - Date.parse(latest.changed_at)) <= HISTORY_COALESCE_MS
    ) {
      const prevChanges = parseJsonCol(latest.changes);
      if (isCoalescableChangeSet(prevChanges) && isCoalescableChangeSet(changes)) {
        const merged = { ...prevChanges };
        for (const [k, delta] of Object.entries(changes)) {
          if (merged[k]) {
            merged[k] = { old: merged[k].old, new: delta.new };
          } else {
            merged[k] = delta;
          }
          if (JSON.stringify(merged[k].old) === JSON.stringify(merged[k].new)) {
            delete merged[k];
          }
        }
        if (Object.keys(merged).length > 0) {
          await tx.query(
            'UPDATE task_history SET changed_at = $1, changes = $2::jsonb, snapshot = $3::jsonb WHERE id = $4',
            [now, JSON.stringify(merged), JSON.stringify(snapshot), latest.id]
          );
          return;
        }
      }
    }

    const nextRev = latest ? Number(latest.rev) + 1 : 1;
    await tx.query(
      `INSERT INTO task_history (id, user_id, task_id, rev, changed_at, actor, action, changes, snapshot)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb)`,
      [uid('h'), userId, taskId, nextRev, now, String(actor || 'system'), action, JSON.stringify(changes), JSON.stringify(snapshot)]
    );
  }

  /* ---------- Tasks ---------- */
  async function createTask(userId, input = {}, actor = 'system') {
    const id = input.id ? String(input.id) : uid('t');
    const list = LISTS.has(input.list) ? input.list : 'inbox';
    const done = !!input.done || list === 'done';
    const createdAt = input.createdAt || new Date().toISOString();
    const completedAt = done ? (input.completedAt || new Date().toISOString()) : null;
    const prevList = input.prevList !== undefined
      ? (input.prevList ? String(input.prevList) : null)
      : (list === 'working' ? 'backlog' : list);
    const title = String(input.title || '');
    const waitingFor = String(input.waitingFor || '');
    const due = String(input.due || '');
    const note = String(input.note || '');
    const priority = clampPriority(input.priority);
    const tags = normTags(input.tags);

    await db.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO tasks (id, user_id, title, list, done, created_at, completed_at, waiting_for, due, note, priority, prev_list)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [id, userId, title, list, done, createdAt, completedAt, waitingFor, due, note, priority, prevList]
      );

      for (const raw of tags) {
        const canon = await ensureTag(tx, userId, raw);
        if (canon) {
          await tx.query(
            'INSERT INTO task_tags (user_id, task_id, tag_name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
            [userId, id, canon]
          );
        }
      }

      if (Array.isArray(input.subtasks)) {
        for (let i = 0; i < input.subtasks.length; i++) {
          const s = input.subtasks[i];
          await tx.query(
            `INSERT INTO subtasks (id, task_id, user_id, title, done, note, position)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [s.id ? String(s.id) : uid('s'), id, userId, String(s.title || ''), !!s.done, String(s.note || ''), i]
          );
        }
      }

      if (Array.isArray(input.comments)) {
        for (const c of input.comments) {
          const text = String(c.text || '').trim();
          if (!text) continue;
          await tx.query(
            `INSERT INTO comments (id, task_id, user_id, text, created_at)
             VALUES ($1, $2, $3, $4, $5)`,
            [c.id ? String(c.id) : uid('c'), id, userId, text, c.createdAt || new Date().toISOString()]
          );
        }
      }

      if (Array.isArray(input.workDays)) {
        const hrsMap = input.workHours || {};
        for (const d of input.workDays) {
          if (!DATE_RE.test(String(d))) continue;
          await tx.query(
            `INSERT INTO work_logs (user_id, task_id, work_date, hours)
             VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
            [userId, id, d, clampHours(hrsMap[d] || 0)]
          );
        }
      }

      const newSnap = await buildTaskSnapshotTx(tx, userId, id);
      await recordHistoryTx(tx, { userId, taskId: id, actor, action: 'create', oldSnap: null, newSnap });
    });

    return getTaskById(userId, id);
  }

  async function getTaskById(userId, taskId) {
    const state = await getState(userId);
    return state.tasks.find((t) => t.id === taskId) || null;
  }

  async function updateTask(userId, taskId, patch = {}, actor = 'system') {
    return db.transaction(async (tx) => {
      const oldSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      if (!oldSnap) return null;

      const sets = ['updated_at = NOW()'];
      const vals = [];
      const addSet = (col, val) => {
        vals.push(val);
        sets.push(`${col} = $${vals.length}`);
      };

      if (patch.title !== undefined) addSet('title', String(patch.title));
      if (patch.list !== undefined) {
        if (!LISTS.has(patch.list)) throw new Error('Unbekannte Liste: ' + patch.list);
        addSet('list', patch.list);
      }
      if (patch.done !== undefined) addSet('done', !!patch.done);
      if (patch.completedAt !== undefined) addSet('completed_at', patch.completedAt || null);
      if (patch.waitingFor !== undefined) addSet('waiting_for', String(patch.waitingFor));
      if (patch.due !== undefined) addSet('due', String(patch.due));
      if (patch.note !== undefined) addSet('note', String(patch.note));
      if (patch.priority !== undefined) addSet('priority', clampPriority(patch.priority));
      if (patch.prevList !== undefined) addSet('prev_list', patch.prevList ? String(patch.prevList) : null);

      if (sets.length > 1) {
        vals.push(taskId, userId);
        await tx.query(
          `UPDATE tasks SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND user_id = $${vals.length}`,
          vals
        );
      }

      if (patch.tags !== undefined) {
        await tx.query('DELETE FROM task_tags WHERE user_id = $1 AND task_id = $2', [userId, taskId]);
        for (const raw of normTags(patch.tags)) {
          const canon = await ensureTag(tx, userId, raw);
          if (canon) {
            await tx.query(
              'INSERT INTO task_tags (user_id, task_id, tag_name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
              [userId, taskId, canon]
            );
          }
        }
      }

      const newSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      await recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });

      return taskId;
    }).then((id) => (id ? getTaskById(userId, id) : null));
  }

  async function deleteTask(userId, taskId, actor = 'system') {
    return db.transaction(async (tx) => {
      const oldSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      if (!oldSnap) return false;
      const r = await tx.query('DELETE FROM tasks WHERE id = $1 AND user_id = $2', [taskId, userId]);
      if (r.rowCount > 0) {
        await recordHistoryTx(tx, { userId, taskId, actor, action: 'delete', oldSnap, newSnap: null });
        return true;
      }
      return false;
    });
  }

  /* ---------- Subtasks ---------- */
  async function addSubtask(userId, taskId, input = {}, actor = 'system') {
    return db.transaction(async (tx) => {
      const oldSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      if (!oldSnap) return null;
      const posR = await tx.query('SELECT COALESCE(MAX(position), -1)::int AS max_pos FROM subtasks WHERE task_id = $1', [taskId]);
      const pos = Number(posR.rows[0]?.max_pos ?? -1) + 1;
      const id = input.id ? String(input.id) : uid('s');
      const title = String(input.title || '');
      const done = !!input.done;
      const note = String(input.note || '');
      await tx.query(
        'INSERT INTO subtasks (id, task_id, user_id, title, done, note, position) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [id, taskId, userId, title, done, note, pos]
      );
      const newSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      await recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
      return { id, title, done, note };
    });
  }

  async function updateSubtask(userId, subId, patch = {}, actor = 'system') {
    return db.transaction(async (tx) => {
      const curR = await tx.query('SELECT task_id FROM subtasks WHERE id = $1 AND user_id = $2', [subId, userId]);
      if (!curR.rows[0]) return null;
      const taskId = curR.rows[0].task_id;
      const oldSnap = await buildTaskSnapshotTx(tx, userId, taskId);

      const sets = [];
      const vals = [];
      const addSet = (col, val) => {
        vals.push(val);
        sets.push(`${col} = $${vals.length}`);
      };
      if (patch.title !== undefined) addSet('title', String(patch.title));
      if (patch.done !== undefined) addSet('done', !!patch.done);
      if (patch.note !== undefined) addSet('note', String(patch.note));
      if (!sets.length) {
        const r = await tx.query('SELECT id, title, done, note FROM subtasks WHERE id = $1 AND user_id = $2', [subId, userId]);
        return r.rows[0] ? { id: r.rows[0].id, title: r.rows[0].title, done: !!r.rows[0].done, note: r.rows[0].note } : null;
      }
      vals.push(subId, userId);
      const r = await tx.query(
        `UPDATE subtasks SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND user_id = $${vals.length} RETURNING id, title, done, note`,
        vals
      );
      if (!r.rows[0]) return null;
      const newSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      await recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
      return { id: r.rows[0].id, title: r.rows[0].title, done: !!r.rows[0].done, note: r.rows[0].note };
    });
  }

  async function deleteSubtask(userId, subId, actor = 'system') {
    return db.transaction(async (tx) => {
      const curR = await tx.query('SELECT task_id FROM subtasks WHERE id = $1 AND user_id = $2', [subId, userId]);
      if (!curR.rows[0]) return false;
      const taskId = curR.rows[0].task_id;
      const oldSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      const r = await tx.query('DELETE FROM subtasks WHERE id = $1 AND user_id = $2', [subId, userId]);
      if (r.rowCount > 0) {
        const newSnap = await buildTaskSnapshotTx(tx, userId, taskId);
        await recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
        return true;
      }
      return false;
    });
  }

  async function reorderSubtasks(userId, taskId, orderedIds = [], actor = 'system') {
    return db.transaction(async (tx) => {
      const oldSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      if (!oldSnap) return false;
      for (let i = 0; i < orderedIds.length; i++) {
        await tx.query(
          'UPDATE subtasks SET position = $1 WHERE id = $2 AND task_id = $3 AND user_id = $4',
          [i, String(orderedIds[i]), taskId, userId]
        );
      }
      const newSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      await recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
      return true;
    });
  }

  /* ---------- Comments ---------- */
  async function addComment(userId, taskId, input = {}) {
    const text = String(input.text || '').trim();
    if (!text) throw new Error('Leerer Kommentar');
    const tR = await db.query('SELECT id FROM tasks WHERE id = $1 AND user_id = $2', [taskId, userId]);
    if (tR.rows.length === 0) return null;
    const id = input.id ? String(input.id) : uid('c');
    const createdAt = input.createdAt || new Date().toISOString();
    await db.query(
      'INSERT INTO comments (id, task_id, user_id, text, created_at) VALUES ($1, $2, $3, $4, $5)',
      [id, taskId, userId, text, createdAt]
    );
    return { id, text, createdAt };
  }

  async function deleteComment(userId, commentId) {
    const r = await db.query('DELETE FROM comments WHERE id = $1 AND user_id = $2', [commentId, userId]);
    return r.rowCount > 0;
  }

  /* ---------- Work Logs & Days ---------- */
  async function setWorkLog(userId, taskId, workDate, hours = 0, actor = 'system') {
    if (!DATE_RE.test(String(workDate))) throw new Error('Ungültiges Datum (YYYY-MM-DD erwartet)');
    return db.transaction(async (tx) => {
      const oldSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      if (!oldSnap) return null;
      const h = clampHours(hours);
      await tx.query(
        `INSERT INTO work_logs (user_id, task_id, work_date, hours)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, task_id, work_date) DO UPDATE SET hours = EXCLUDED.hours`,
        [userId, taskId, workDate, h]
      );
      const newSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      await recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
      return { taskId, date: workDate, hours: h };
    });
  }

  async function deleteWorkLog(userId, taskId, workDate, actor = 'system') {
    if (!DATE_RE.test(String(workDate))) throw new Error('Ungültiges Datum (YYYY-MM-DD erwartet)');
    return db.transaction(async (tx) => {
      const oldSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      if (!oldSnap) return false;
      const r = await tx.query(
        'DELETE FROM work_logs WHERE user_id = $1 AND task_id = $2 AND work_date = $3',
        [userId, taskId, workDate]
      );
      if (r.rowCount > 0) {
        const newSnap = await buildTaskSnapshotTx(tx, userId, taskId);
        await recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
        return true;
      }
      return false;
    });
  }

  async function setDayNotes(userId, workDate, notes) {
    if (!DATE_RE.test(String(workDate))) throw new Error('Ungültiges Datum (YYYY-MM-DD erwartet)');
    const html = String(notes || '');
    await db.query(
      `INSERT INTO days (user_id, work_date, notes)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, work_date) DO UPDATE SET notes = EXCLUDED.notes`,
      [userId, workDate, html]
    );
    return { date: workDate, notes: html };
  }

  async function addExtra(userId, workDate, input = {}) {
    if (!DATE_RE.test(String(workDate))) throw new Error('Ungültiges Datum (YYYY-MM-DD erwartet)');
    const title = String(input.title || '').trim();
    if (!title) throw new Error('Leerer Titel');
    const id = input.id ? String(input.id) : uid('x');
    const hours = clampHours(input.hours || 0);
    const createdAt = input.createdAt || new Date().toISOString();
    await db.query(
      'INSERT INTO day_extras (id, user_id, work_date, title, hours, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, userId, workDate, title, hours, createdAt]
    );
    return { id, date: workDate, title, hours };
  }

  async function updateExtra(userId, extraId, patch = {}) {
    const sets = [];
    const vals = [];
    if (patch.title !== undefined) {
      vals.push(String(patch.title));
      sets.push(`title = $${vals.length}`);
    }
    if (patch.hours !== undefined) {
      vals.push(clampHours(patch.hours));
      sets.push(`hours = $${vals.length}`);
    }
    if (!sets.length) return null;
    vals.push(extraId, userId);
    const r = await db.query(
      `UPDATE day_extras SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND user_id = $${vals.length} RETURNING id, work_date, title, hours`,
      vals
    );
    if (!r.rows[0]) return null;
    return { id: r.rows[0].id, date: r.rows[0].work_date, title: r.rows[0].title, hours: Number(r.rows[0].hours) };
  }

  async function deleteExtra(userId, extraId) {
    const r = await db.query('DELETE FROM day_extras WHERE id = $1 AND user_id = $2', [extraId, userId]);
    return r.rowCount > 0;
  }

  /* ---------- Tags ---------- */
  async function createTag(userId, name) {
    return db.transaction((tx) => ensureTag(tx, userId, name));
  }

  async function renameOrMergeTag(userId, oldName, newName) {
    const cleanNew = String(newName || '').trim();
    if (!cleanNew) throw new Error('Tag-Name darf nicht leer sein');

    return db.transaction(async (tx) => {
      const oldR = await tx.query(
        'SELECT name FROM tags WHERE user_id = $1 AND LOWER(name) = LOWER($2)',
        [userId, String(oldName || '').trim()]
      );
      if (oldR.rows.length === 0) return false;
      const oldExact = oldR.rows[0].name;

      const targetR = await tx.query(
        'SELECT name FROM tags WHERE user_id = $1 AND LOWER(name) = LOWER($2)',
        [userId, cleanNew]
      );

      if (targetR.rows.length === 0) {
        await tx.query(
          'UPDATE tags SET name = $1 WHERE user_id = $2 AND name = $3',
          [cleanNew, userId, oldExact]
        );
        return true;
      }

      const targetExact = targetR.rows[0].name;
      if (targetExact.toLowerCase() === oldExact.toLowerCase()) {
        if (targetExact !== cleanNew) {
          await tx.query(
            'UPDATE tags SET name = $1 WHERE user_id = $2 AND name = $3',
            [cleanNew, userId, oldExact]
          );
        }
        return true;
      }

      // Merge into different existing tag
      await tx.query(
        `INSERT INTO task_tags (user_id, task_id, tag_name)
         SELECT user_id, task_id, $1 FROM task_tags WHERE user_id = $2 AND tag_name = $3
         ON CONFLICT DO NOTHING`,
        [targetExact, userId, oldExact]
      );
      await tx.query('DELETE FROM tags WHERE user_id = $1 AND name = $2', [userId, oldExact]);
      return true;
    });
  }

  async function deleteTag(userId, name) {
    const r = await db.query(
      'DELETE FROM tags WHERE user_id = $1 AND LOWER(name) = LOWER($2)',
      [userId, String(name || '').trim()]
    );
    return r.rowCount > 0;
  }

  /* ---------- Attachments ---------- */
  async function saveAttachment(userId, { filename, mime, buffer }) {
    const id = uid('att');
    const cleanMime = String(mime || 'application/octet-stream');
    const cleanName = String(filename || id);
    const now = new Date().toISOString();
    await db.query(
      'INSERT INTO attachments (id, user_id, filename, mime, data, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, userId, cleanName, cleanMime, buffer, now]
    );
    return { id, filename: cleanName, mime: cleanMime, url: `/api/attachments/${id}` };
  }

  async function getAttachment(userId, attachmentId) {
    const r = await db.query(
      'SELECT id, filename, mime, data FROM attachments WHERE id = $1 AND user_id = $2',
      [attachmentId, userId]
    );
    if (!r.rows[0]) return null;
    const row = r.rows[0];
    return {
      id: row.id,
      filename: row.filename,
      mime: row.mime,
      data: Buffer.from(row.data),
    };
  }

  /* ---------- Task History & Restore ---------- */
  async function getTaskHistory(userId, taskId) {
    const r = await db.query(
      `SELECT id, task_id, rev, changed_at, actor, action, changes, snapshot
       FROM task_history
       WHERE user_id = $1 AND task_id = $2
       ORDER BY rev DESC`,
      [userId, taskId]
    );
    return r.rows.map((row) => ({
      id: row.id,
      taskId: row.task_id,
      rev: Number(row.rev),
      changedAt: row.changed_at,
      actor: row.actor,
      action: row.action,
      changes: parseJsonCol(row.changes),
      snapshot: parseJsonCol(row.snapshot),
    }));
  }

  async function restoreTaskRevision(userId, taskId, rev, actor = 'system') {
    const restoredId = await db.transaction(async (tx) => {
      let histR;
      if (rev !== undefined && rev !== null) {
        histR = await tx.query(
          'SELECT rev, snapshot FROM task_history WHERE user_id = $1 AND task_id = $2 AND rev = $3',
          [userId, taskId, Number(rev)]
        );
      } else {
        histR = await tx.query(
          'SELECT rev, snapshot FROM task_history WHERE user_id = $1 AND task_id = $2 ORDER BY rev DESC LIMIT 1',
          [userId, taskId]
        );
      }
      if (!histR.rows[0]) return null;

      const snap = parseJsonCol(histR.rows[0].snapshot);
      const oldSnap = await buildTaskSnapshotTx(tx, userId, taskId);

      const list = LISTS.has(snap.list) ? snap.list : 'inbox';
      const done = !!snap.done || list === 'done';

      if (oldSnap) {
        await tx.query(
          `UPDATE tasks
           SET title = $1, list = $2, done = $3, completed_at = $4, waiting_for = $5,
               due = $6, note = $7, priority = $8, prev_list = $9, updated_at = NOW()
           WHERE id = $10 AND user_id = $11`,
          [
            String(snap.title || ''),
            list,
            done,
            done ? (snap.completedAt || new Date().toISOString()) : null,
            String(snap.waitingFor || ''),
            String(snap.due || ''),
            String(snap.note || ''),
            clampPriority(snap.priority),
            snap.prevList || null,
            taskId,
            userId,
          ]
        );
        await tx.query('DELETE FROM subtasks WHERE task_id = $1 AND user_id = $2', [taskId, userId]);
        await tx.query('DELETE FROM task_tags WHERE task_id = $1 AND user_id = $2', [taskId, userId]);
        await tx.query('DELETE FROM work_logs WHERE task_id = $1 AND user_id = $2', [taskId, userId]);
      } else {
        await tx.query(
          `INSERT INTO tasks (id, user_id, title, list, done, created_at, completed_at, waiting_for, due, note, priority, prev_list)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            taskId,
            userId,
            String(snap.title || ''),
            list,
            done,
            snap.createdAt || new Date().toISOString(),
            done ? (snap.completedAt || new Date().toISOString()) : null,
            String(snap.waitingFor || ''),
            String(snap.due || ''),
            String(snap.note || ''),
            clampPriority(snap.priority),
            snap.prevList || null,
          ]
        );
      }

      for (const raw of normTags(snap.tags)) {
        const canon = await ensureTag(tx, userId, raw);
        if (canon) {
          await tx.query(
            'INSERT INTO task_tags (user_id, task_id, tag_name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
            [userId, taskId, canon]
          );
        }
      }

      const subs = Array.isArray(snap.subtasks) ? snap.subtasks : [];
      for (let i = 0; i < subs.length; i++) {
        const s = subs[i];
        await tx.query(
          `INSERT INTO subtasks (id, task_id, user_id, title, done, note, position)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [s.id ? String(s.id) : uid('s'), taskId, userId, String(s.title || ''), !!s.done, String(s.note || ''), i]
        );
      }

      const hrsMap = snap.workHours || {};
      for (const d of snap.workDays || []) {
        if (!DATE_RE.test(String(d))) continue;
        await tx.query(
          'INSERT INTO work_logs (user_id, task_id, work_date, hours) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
          [userId, taskId, d, clampHours(hrsMap[d] || 0)]
        );
      }

      const newSnap = await buildTaskSnapshotTx(tx, userId, taskId);
      await recordHistoryTx(tx, { userId, taskId, actor, action: 'restore', oldSnap, newSnap });
      return taskId;
    });

    return restoredId ? getTaskById(userId, restoredId) : null;
  }

  async function listDeletedTasks(userId) {
    const r = await db.query(
      `SELECT h.task_id, h.rev, h.changed_at, h.actor, h.snapshot
       FROM task_history h
       WHERE h.user_id = $1
         AND h.action = 'delete'
         AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id = h.task_id AND t.user_id = h.user_id)
         AND h.rev = (
           SELECT MAX(h2.rev) FROM task_history h2 WHERE h2.user_id = h.user_id AND h2.task_id = h.task_id
         )
       ORDER BY h.changed_at DESC
       LIMIT 50`,
      [userId]
    );
    return r.rows.map((row) => ({
      taskId: row.task_id,
      rev: Number(row.rev),
      deletedAt: row.changed_at,
      actor: row.actor,
      snapshot: parseJsonCol(row.snapshot),
    }));
  }

  return {
    countUsers,
    createUser,
    getUserById,
    getUserByUsername,
    verifyUserCredentials,
    changeUserPassword,
    createApiToken,
    listApiTokens,
    deleteApiToken,
    getUserByTokenHash,
    getState,
    createTask,
    getTaskById,
    updateTask,
    deleteTask,
    addSubtask,
    updateSubtask,
    deleteSubtask,
    reorderSubtasks,
    addComment,
    deleteComment,
    setWorkLog,
    deleteWorkLog,
    setDayNotes,
    addExtra,
    updateExtra,
    deleteExtra,
    createTag,
    renameOrMergeTag,
    deleteTag,
    saveAttachment,
    getAttachment,
    getTaskHistory,
    restoreTaskRevision,
    listDeletedTasks,
  };
}

module.exports = {
  createStore,
  LISTS,
  // Reine Helfer exportiert für Unit-Tests (kein Verhaltenseffekt in Produktion).
  normTags,
  clampHours,
  clampPriority,
  diffSnapshots,
  isCoalescableChangeSet,
  stableSubtasks,
  parseJsonCol,
};
