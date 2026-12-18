'use strict';

const { ERROR_CODES, HttpError } = require('../errors');
const {
  LISTS,
  DATE_RE,
  uid,
  normTags,
  clampHours,
  clampPriority,
} = require('../domain');
const { parseJsonCol } = require('../services/history-service');

/** Tasks, full-state assembly and revision restore. */
function createTaskRepo(db, { history, tags, projects, access, pages = null }) {
  // Project assignment guard (active + owned). Optional so direct repo
  // constructions in older call sites keep working.
  const assertAssignable = projects && projects.assertAssignable
    ? (q, u, p) => projects.assertAssignable(q, u, p)
    : async (q, u, p) => (p ? String(p) : null);
  const assignableProjectId = projects && projects.assignableProjectId
    ? (q, u, p) => projects.assignableProjectId(q, u, p)
    : async (q, u, p) => (p ? String(p) : null);
  async function getState(userId) {
    const ownedOrShared = `SELECT id FROM tasks
      WHERE COALESCE(owner_id, user_id) = $1
         OR project_id IN (SELECT project_id FROM project_members WHERE user_id = $1)`;
    const [tasksR, subsR, commentsR, workR, taskTagsR, daysR, extrasR, tagsR, projectsList, projectCommentsR] = await Promise.all([
      db.query(`SELECT t.*, COALESCE(ou.display_name, ou.username, '') AS owner_name
        FROM tasks t LEFT JOIN users ou ON ou.id = COALESCE(t.owner_id, t.user_id)
        WHERE t.id IN (${ownedOrShared}) ORDER BY t.created_at DESC, t.id DESC`, [userId]),
      db.query(`SELECT * FROM subtasks WHERE task_id IN (${ownedOrShared}) ORDER BY position ASC, id ASC`, [userId]),
      db.query(`SELECT * FROM comments WHERE task_id IN (${ownedOrShared}) ORDER BY created_at ASC, id ASC`, [userId]),
      db.query('SELECT task_id, work_date, hours, task_title FROM work_logs WHERE user_id = $1 ORDER BY work_date ASC', [userId]),
      db.query(`SELECT task_id, tag_name FROM task_tags WHERE task_id IN (${ownedOrShared}) ORDER BY tag_name ASC`, [userId]),
      db.query('SELECT work_date, notes FROM days WHERE user_id = $1', [userId]),
      db.query('SELECT id, work_date, title, hours, project_id FROM day_extras WHERE user_id = $1 ORDER BY created_at ASC, id ASC', [userId]),
      db.query('SELECT name FROM tags WHERE user_id = $1 ORDER BY name ASC', [userId]),
      projects.listProjects(userId),
      db.query('SELECT id, project_id, text, created_at FROM project_comments WHERE project_id IN (SELECT project_id FROM project_members WHERE user_id = $1) ORDER BY created_at ASC, id ASC', [userId]),
    ]);

    const projectRoleById = new Map(projectsList.map((p) => [p.id, p.role]));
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
        projectId: row.project_id || null,
        ownerId: row.owner_id || row.user_id || null,
        ownerName: row.owner_name || '',
        createdBy: row.user_id || null,
        accessRole: null,
        tags: [],
        workDays: [],
      };
      t.owned = t.ownerId === userId;
      t.accessRole = t.owned ? 'owner' : (projectRoleById.get(t.projectId) || null);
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
        projectId: ex.project_id || null,
      });
    }

    // Work logs stay with the worker. If the task is no longer accessible,
    // keep the date/hours as a read-only historical diary entry.
    for (const w of workR.rows) {
      if (taskMap.has(w.task_id)) continue;
      const date = w.work_date;
      if (!days[date]) days[date] = { notes: '' };
      if (!days[date].extras) days[date].extras = [];
      days[date].extras.push({
        id: `hist-${w.task_id}-${date}`,
        title: String(w.task_title || 'Aufgabe'),
        hours: Number(w.hours || 0),
        historical: true,
        taskId: w.task_id,
      });
    }

    const tagNames = tagsR.rows.map((r) => r.name);
    const projectMap = new Map(projectsList.map((p) => [p.id, p]));
    for (const c of projectCommentsR.rows) {
      const p = projectMap.get(c.project_id);
      if (!p) continue;
      if (!p.comments) p.comments = [];
      p.comments.push({ id: c.id, text: c.text, createdAt: c.created_at });
    }

    // Optional description pages. Empty arrays keep old projects unchanged and
    // make the "no pages" opt-out explicit for the client.
    const pagesByProject = new Map();
    if (pages && projectsList.length) {
      const rows = await pages.listPagesForOwnerIds(db, projectsList.map((p) => p.id));
      for (const row of rows) {
        if (!pagesByProject.has(row.ownerId)) pagesByProject.set(row.ownerId, []);
        pagesByProject.get(row.ownerId).push({
          id: row.id,
          title: row.title,
          content: row.content,
          contentFormat: row.contentFormat,
          revision: row.revision,
          position: row.position,
          updatedAt: row.updatedAt,
          updatedBy: row.updatedBy,
        });
      }
    }
    for (const p of projectsList) p.pages = pagesByProject.get(p.id) || [];

    return { tasks, days, tags: tagNames, projects: projectsList };
  }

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
    const tagList = normTags(input.tags);

    await db.transaction(async (tx) => {
      // Only active, owned projects may receive a task (no-op without projectId;
      // legacy clients that never send projectId keep working unchanged).
      const projectId = await assertAssignable(tx, userId, input.projectId);
      await tx.query(
        `INSERT INTO tasks (id, user_id, owner_id, title, list, done, created_at, completed_at, waiting_for, due, note, priority, prev_list, project_id)
         VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [id, userId, title, list, done, createdAt, completedAt, waitingFor, due, note, priority, prevList, projectId]
      );

      for (const raw of tagList) {
        const canon = await tags.ensureTag(tx, userId, raw);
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
            `INSERT INTO work_logs (user_id, task_id, work_date, hours, task_title)
             VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
            [userId, id, d, clampHours(hrsMap[d] || 0), title]
          );
        }
      }

      const newSnap = await history.buildTaskSnapshotTx(tx, userId, id);
      await history.recordHistoryTx(tx, { userId, taskId: id, actor, action: 'create', oldSnap: null, newSnap });
    });

    return getTaskById(userId, id);
  }

  async function getTaskById(userId, taskId) {
    const state = await getState(userId);
    return state.tasks.find((t) => t.id === taskId) || null;
  }

  async function updateTask(userId, taskId, patch = {}, actor = 'system') {
    let transferredOwner = null;
    return db.transaction(async (tx) => {
      if (!(await access.canEditTask(tx, userId, taskId))) return null;
      const oldSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      if (!oldSnap) return null;

      const sets = ['updated_at = NOW()'];
      const vals = [];
      const addSet = (col, val) => {
        vals.push(val);
        sets.push(`${col} = $${vals.length}`);
      };

      if (patch.title !== undefined) addSet('title', String(patch.title));
      if (patch.list !== undefined) {
        if (!LISTS.has(patch.list)) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Unbekannte Liste: ' + patch.list);
        addSet('list', patch.list);
      }
      if (patch.done !== undefined) addSet('done', !!patch.done);
      if (patch.completedAt !== undefined) addSet('completed_at', patch.completedAt || null);
      if (patch.waitingFor !== undefined) addSet('waiting_for', String(patch.waitingFor));
      if (patch.due !== undefined) addSet('due', String(patch.due));
      if (patch.note !== undefined) addSet('note', String(patch.note));
      if (patch.priority !== undefined) addSet('priority', clampPriority(patch.priority));
      if (patch.prevList !== undefined) addSet('prev_list', patch.prevList ? String(patch.prevList) : null);
      if (patch.projectId !== undefined) {
        // null clears the assignment; a value must be an active editable project.
        addSet('project_id', await assertAssignable(tx, userId, patch.projectId));
      }
      if (patch.ownerId !== undefined) {
        if (!(await access.canTransferTask(tx, userId, taskId))) {
          throw new HttpError(403, ERROR_CODES.PROJECT_FORBIDDEN, 'Keine Berechtigung zum Übertragen dieser Aufgabe');
        }
        const task = await access.taskRow(tx, taskId);
        const nextOwner = patch.ownerId ? String(patch.ownerId) : null;
        if (task.project_id) {
          if (!nextOwner) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Projektaufgaben brauchen einen Owner');
          const role = await access.roleFor(tx, nextOwner, task.project_id);
          if (role !== 'owner' && role !== 'editor') {
            throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Neuer Owner muss Owner oder Editor im Projekt sein');
          }
        }
        addSet('owner_id', nextOwner);
        if (nextOwner) transferredOwner = nextOwner;
      }

      if (sets.length > 1) {
        vals.push(taskId);
        await tx.query(
          `UPDATE tasks SET ${sets.join(', ')} WHERE id = $${vals.length}`,
          vals
        );
      }

      if (patch.tags !== undefined) {
        const task = await access.taskRow(tx, taskId);
        const dataOwner = task.owner_id || task.user_id;
        await tx.query('DELETE FROM task_tags WHERE user_id = $1 AND task_id = $2', [dataOwner, taskId]);
        for (const raw of normTags(patch.tags)) {
          const canon = await tags.ensureTag(tx, dataOwner, raw);
          if (canon) {
            await tx.query(
              'INSERT INTO task_tags (user_id, task_id, tag_name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
              [dataOwner, taskId, canon]
            );
          }
        }
      }

      const newSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      await history.recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });

      return transferredOwner ? { id: taskId, ownerId: transferredOwner, ok: true } : taskId;
    }).then((result) => {
      if (!result) return null;
      if (typeof result === 'string') return getTaskById(userId, result);
      return result;
    });
  }

  async function deleteTask(userId, taskId, actor = 'system') {
    return db.transaction(async (tx) => {
      if (!(await access.canDeleteTask(tx, userId, taskId))) return false;
      const oldSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      if (!oldSnap) return false;
      const r = await tx.query('DELETE FROM tasks WHERE id = $1', [taskId]);
      if (r.rowCount > 0) {
        await history.recordHistoryTx(tx, { userId, taskId, actor, action: 'delete', oldSnap, newSnap: null });
        return true;
      }
      return false;
    });
  }

  async function restoreTaskRevision(userId, taskId, rev, actor = 'system') {
    const restoredId = await db.transaction(async (tx) => {
      let histR;
      if (rev !== undefined && rev !== null) {
        histR = await tx.query(
          'SELECT rev, snapshot FROM task_history WHERE task_id = $1 AND rev = $2',
          [taskId, Number(rev)]
        );
      } else {
        histR = await tx.query(
          'SELECT rev, snapshot FROM task_history WHERE task_id = $1 ORDER BY rev DESC LIMIT 1',
          [taskId]
        );
      }
      if (!histR.rows[0]) return null;

      const snap = parseJsonCol(histR.rows[0].snapshot);
      const oldSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);

      const list = LISTS.has(snap.list) ? snap.list : 'inbox';
      const done = !!snap.done || list === 'done';
      // Legacy snapshots have no projectId -> null. Existing/inactive/foreign
      // projects are dropped instead of failing the restore.
      const projectId = await assignableProjectId(tx, userId, snap.projectId);

      if (oldSnap) {
        await tx.query(
          `UPDATE tasks
           SET title = $1, list = $2, done = $3, completed_at = $4, waiting_for = $5,
               due = $6, note = $7, priority = $8, prev_list = $9, project_id = $10, updated_at = NOW()
           WHERE id = $11`,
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
            projectId,
            taskId,
          ]
        );
        await tx.query('DELETE FROM subtasks WHERE task_id = $1', [taskId]);
        await tx.query('DELETE FROM task_tags WHERE task_id = $1', [taskId]);
        await tx.query('DELETE FROM work_logs WHERE task_id = $1 AND user_id = $2', [taskId, userId]);
      } else {
        await tx.query(
          `INSERT INTO tasks (id, user_id, owner_id, title, list, done, created_at, completed_at, waiting_for, due, note, priority, prev_list, project_id)
           VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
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
            projectId,
          ]
        );
      }

      for (const raw of normTags(snap.tags)) {
        const canon = await tags.ensureTag(tx, userId, raw);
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
          'INSERT INTO work_logs (user_id, task_id, work_date, hours, task_title) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
          [userId, taskId, d, clampHours(hrsMap[d] || 0), String(snap.title || '')]
        );
      }

      const newSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      await history.recordHistoryTx(tx, { userId, taskId, actor, action: 'restore', oldSnap, newSnap });
      return taskId;
    });

    return restoredId ? getTaskById(userId, restoredId) : null;
  }

  return { getState, createTask, getTaskById, updateTask, deleteTask, restoreTaskRevision };
}

module.exports = { createTaskRepo };
