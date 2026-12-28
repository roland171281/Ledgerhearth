'use strict';

const { uid } = require('../domain');
const { ERROR_CODES, HttpError } = require('../errors');
const { createHistoryDocumentProjector } = require('./history-document-projection');
const {
  HISTORY_COALESCE_MS,
  parseJsonCol,
  diffSnapshots,
  isCoalescableChangeSet,
} = require('../services/history-service');

/**
 * Trac-style task history: snapshots, revision writes/coalescing and queries.
 * All write helpers operate on a caller-provided transaction (`tx`).
 */
/**
 * Creates task-history persistence and applies shared project visibility.
 * @param {object} db Query-capable database handle.
 * @param {{access: {authorize: Function, projectIdsFor: Function, lockTaskAccessTx: Function}, links: {resolveLinkTargetFor: Function}}} dependencies Central access and typed-link projection.
 * @returns {object} History and trash repository methods.
 * @throws {TypeError} When shared authorization, visibility, task locking, or link projection is missing.
 */
function createHistoryRepo(db, { access, links } = {}) {
  if (typeof access?.authorize !== 'function' || typeof access?.projectIdsFor !== 'function' ||
      typeof access?.lockTaskAccessTx !== 'function' || typeof links?.resolveLinkTargetFor !== 'function') {
    throw new TypeError('History repository requires shared authorization, visibility, locking, and link projection.');
  }
  const { redactSnapshotDocuments } = createHistoryDocumentProjector(links);

  function isPrivateWorkOnlyRevision(changes) {
    const keys = Object.keys(changes);
    return keys.length === 1 && keys[0] === 'work';
  }

  async function readableProjectIds(q, userId, snapshots) {
    const projectIds = [...new Set(snapshots.map((snapshot) => snapshot?.projectId).filter(Boolean))];
    if (!projectIds.length) return new Set();
    const readableIds = new Set(await access.projectIdsFor(q, userId));
    return new Set(projectIds.filter((projectId) => readableIds.has(projectId)));
  }

  function projectIdForReader(projectId, readableIds) {
    return projectId && readableIds.has(projectId) ? projectId : null;
  }

  function concealHistoryProject(changes, snapshot, readableIds) {
    if (snapshot.projectId) snapshot.projectId = projectIdForReader(snapshot.projectId, readableIds);
    if (changes.projectId) {
      changes.projectId.old = projectIdForReader(changes.projectId.old, readableIds);
      changes.projectId.new = projectIdForReader(changes.projectId.new, readableIds);
    }
  }

  async function buildTaskSnapshotTx(tx, userId, taskId) {
    const tR = await tx.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
    const row = tR.rows[0];
    if (!row) return null;

    const [subsR, workR, tagsR] = await Promise.all([
      tx.query('SELECT id, title, done, note FROM subtasks WHERE task_id = $1 ORDER BY position ASC, id ASC', [taskId]),
      tx.query('SELECT work_date, hours FROM work_logs WHERE task_id = $1 AND user_id = $2 ORDER BY work_date ASC', [taskId, userId]),
      tx.query('SELECT name FROM task_labels WHERE task_id = $1 ORDER BY name ASC', [taskId]),
    ]);

    const workDays = [];
    const workHours = {};
    for (const w of workR.rows) {
      workDays.push(w.work_date);
      const h = Number(w.hours || 0);
      if (h > 0) workHours[w.work_date] = h;
    }

    return {
      id: row.id,
      creatorId: row.user_id,
      ownerId: row.owner_id || row.user_id,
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
      projectId: row.project_id || null,
      tags: tagsR.rows.map((r) => r.name),
      subtasks: subsR.rows.map((s) => ({
        id: s.id,
        title: s.title || '',
        done: !!s.done,
        note: s.note || '',
      })),
      workDays,
      workHours,
    };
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
      changes = { restored: { old: oldSnap ? (oldSnap.title || '(deleted)') : '(deleted)', new: newSnap.title || '(untitled)' } };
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
      `INSERT INTO task_history (
         id, user_id, task_id, rev, changed_at, actor, action, changes, snapshot, trash_restore_eligible
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10)`,
      [uid('h'), userId, taskId, nextRev, now, String(actor || 'system'), action, JSON.stringify(changes),
        JSON.stringify(snapshot), action === 'delete']
    );
  }

  async function getTaskHistory(userId, taskId) {
    return db.transaction(async (tx) => {
      await access.lockTaskAccessTx(tx, taskId);
      const allowed = await access.authorize(tx, {
        userId, action: 'task.history.read', resource: { type: 'task', id: taskId },
      });
      if (!allowed) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
      const r = await tx.query(
        `SELECT id, task_id, user_id, rev, changed_at, actor, action, changes, snapshot
         FROM task_history
         WHERE task_id = $1
         ORDER BY history_seq DESC`,
        [taskId]
      );
      const hiddenUserIds = new Set(r.rows
        .filter((row) => row.user_id !== userId && isPrivateWorkOnlyRevision(parseJsonCol(row.changes)))
        .map((row) => row.user_id));
      const readableIds = await readableProjectIds(tx, userId, r.rows.map((row) => parseJsonCol(row.snapshot)));
      const visible = r.rows.flatMap((row) => {
        const changes = parseJsonCol(row.changes);
        const snapshot = parseJsonCol(row.snapshot);
        // Worklogs are personal. Another member may see the task revision, but
        // never the work hours of a different actor.
        if (row.user_id !== userId) {
          if (isPrivateWorkOnlyRevision(changes)) return [];
          snapshot.workDays = [];
          snapshot.workHours = {};
          delete changes.work;
        }
        concealHistoryProject(changes, snapshot, readableIds);
        return [{
          id: row.id,
          taskId: row.task_id,
          rev: hiddenUserIds.has(row.user_id) ? null : Number(row.rev),
          changedAt: row.changed_at,
          actor: row.actor,
          action: row.action,
          changes,
          snapshot,
        }];
      });
      for (const entry of visible) await redactSnapshotDocuments(tx, userId, entry.changes, entry.snapshot);
      return visible.map((entry, index) => ({ ...entry, displayRev: visible.length - index }));
    });
  }

  async function listDeletedTasks(userId) {
    const r = await db.query(
      `SELECT h.id, h.task_id, h.user_id, h.rev, h.changed_at, h.actor, h.snapshot,
              h.trash_restore_eligible, h.history_seq
       FROM task_history h
       WHERE (h.user_id = $1 OR h.snapshot->>'ownerId' = $1)
         AND h.action = 'delete'
         AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id = h.task_id)
         AND h.rev = (
           SELECT MAX(h2.rev) FROM task_history h2 WHERE h2.user_id = h.user_id AND h2.task_id = h.task_id
         )
         AND NOT EXISTS (
           SELECT 1 FROM task_history h2
           WHERE h2.task_id = h.task_id AND h2.history_seq > h.history_seq
         )
       ORDER BY h.history_seq DESC
       LIMIT 50`,
      [userId]
    );
    const readableIds = await readableProjectIds(db, userId, r.rows.map((row) => parseJsonCol(row.snapshot)));
    const deleted = r.rows.map((row) => {
      const snapshot = parseJsonCol(row.snapshot);
      if (row.user_id !== userId) {
        snapshot.workDays = [];
        snapshot.workHours = {};
      }
      snapshot.projectId = projectIdForReader(snapshot.projectId, readableIds);
      return {
        userId: row.user_id,
        taskId: row.task_id,
        historyId: row.id,
        rev: row.user_id === userId ? Number(row.rev) : null,
        deletedAt: row.changed_at,
        actor: row.actor,
        restoreEligible: !!row.trash_restore_eligible,
        purgeEligible: row.user_id === userId,
        legacyRevEligible: row.user_id === userId,
        snapshot,
      };
    });
    for (const entry of deleted) {
      await redactSnapshotDocuments(db, userId, {}, entry.snapshot);
      delete entry.userId;
    }
    return deleted;
  }

  return {
    buildTaskSnapshotTx,
    recordHistoryTx,
    getTaskHistory,
    listDeletedTasks,
  };
}

module.exports = { createHistoryRepo };
