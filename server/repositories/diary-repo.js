'use strict';

const { ERROR_CODES, HttpError } = require('../errors');
const { DATE_RE, uid, clampHours } = require('../domain');

/** Diary: work logs per task/day, day notes and "extras" (work without a task). */
/**
 * Creates actor-scoped diary storage with shared authorization and task locks.
 * @param {object} db Query and transaction capable database handle.
 * @param {{history: object, policy: object, lockTaskAccessTx: Function}} dependencies Repository dependencies.
 * @returns {object} Work-log, day-note, and extra mutation methods.
 * @throws {TypeError} When required policy or task-lock methods are incomplete.
 */
function createDiaryRepo(db, { history, policy, lockTaskAccessTx }) {
  if (typeof policy?.authorize !== 'function' || typeof policy?.lockProjectTx !== 'function' ||
      typeof lockTaskAccessTx !== 'function') {
    throw new TypeError('createDiaryRepo requires the authorization policy');
  }
  async function lockProjectsTx(tx, projectIds) {
    for (const projectId of [...new Set(projectIds.filter(Boolean).map(String))].sort()) {
      await policy.lockProjectTx(tx, projectId);
    }
  }

  async function canReadProject(tx, userId, projectId) {
    return policy.authorize(tx, {
      userId, action: 'project.read', resource: { type: 'project', id: projectId },
    });
  }
  async function setWorkLog(userId, taskId, workDate, hours = 0, actor = 'system') {
    if (!DATE_RE.test(String(workDate))) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid date (YYYY-MM-DD expected)');
    return db.transaction(async (tx) => {
      await lockTaskAccessTx(tx, taskId);
      const existing = await tx.query(
        'SELECT 1 FROM work_logs WHERE user_id = $1 AND task_id = $2 AND work_date = $3',
        [userId, taskId, workDate]
      );
      const action = existing.rows[0] ? 'worklog.update' : 'worklog.create';
      if (!(await policy.authorize(tx, {
        userId, action, resource: { type: 'task', id: taskId },
      }))) return null;
      const oldSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      if (!oldSnap) return null;
      const h = clampHours(hours);
      const titleR = await tx.query('SELECT title FROM tasks WHERE id = $1', [taskId]);
      const taskTitle = titleR.rows[0]?.title || '';
      await tx.query(
        `INSERT INTO work_logs (user_id, task_id, work_date, hours, task_title)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, task_id, work_date)
         DO UPDATE SET hours = EXCLUDED.hours, task_title = EXCLUDED.task_title`,
        [userId, taskId, workDate, h, taskTitle]
      );
      const newSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      await history.recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
      return { taskId, date: workDate, hours: h };
    });
  }

  async function deleteWorkLog(userId, taskId, workDate, actor = 'system') {
    if (!DATE_RE.test(String(workDate))) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid date (YYYY-MM-DD expected)');
    return db.transaction(async (tx) => {
      await lockTaskAccessTx(tx, taskId);
      if (!(await policy.authorize(tx, {
        userId, action: 'worklog.delete', resource: { type: 'task', id: taskId },
      }))) return false;
      const oldSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      if (!oldSnap) return false;
      const r = await tx.query(
        'DELETE FROM work_logs WHERE user_id = $1 AND task_id = $2 AND work_date = $3',
        [userId, taskId, workDate]
      );
      if (r.rowCount > 0) {
        const newSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
        await history.recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
        return true;
      }
      return false;
    });
  }

  async function setDayNotes(userId, workDate, notes) {
    if (!DATE_RE.test(String(workDate))) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid date (YYYY-MM-DD expected)');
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
    if (!DATE_RE.test(String(workDate))) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid date (YYYY-MM-DD expected)');
    const title = String(input.title || '').trim();
    if (!title) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Leerer Titel');
    const id = input.id ? String(input.id) : uid('x');
    const hours = clampHours(input.hours || 0);
    const projectId = input.projectId ? String(input.projectId) : null;
    const createdAt = input.createdAt || new Date().toISOString();
    return db.transaction(async (tx) => {
      if (projectId) {
        await lockProjectsTx(tx, [projectId]);
        if (!(await canReadProject(tx, userId, projectId))) return null;
      }
      await tx.query(
        'INSERT INTO day_extras (id, user_id, work_date, title, hours, project_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [id, userId, workDate, title, hours, projectId, createdAt]
      );
      return { id, date: workDate, title, hours, projectId };
    });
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
    if (patch.projectId !== undefined) {
      vals.push(patch.projectId ? String(patch.projectId) : null);
      sets.push(`project_id = $${vals.length}`);
    }
    if (!sets.length) return null;
    return db.transaction(async (tx) => {
      const observed = await tx.query('SELECT project_id FROM day_extras WHERE id = $1 AND user_id = $2', [extraId, userId]);
      if (!observed.rows[0]) return null;
      const nextProjectId = patch.projectId ? String(patch.projectId) : null;
      await lockProjectsTx(tx, [observed.rows[0].project_id, nextProjectId]);
      const current = await tx.query(
        'SELECT project_id FROM day_extras WHERE id = $1 AND user_id = $2 FOR UPDATE', [extraId, userId]
      );
      if (!current.rows[0]) return null;
      if ((current.rows[0].project_id || null) !== (observed.rows[0].project_id || null)) {
        throw new HttpError(409, ERROR_CODES.REVISION_CONFLICT, 'Der Eintrag wurde gleichzeitig geändert');
      }
      if (nextProjectId && !(await canReadProject(tx, userId, nextProjectId))) return null;
      vals.push(extraId, userId);
      const r = await tx.query(
        `UPDATE day_extras SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND user_id = $${vals.length} RETURNING id, work_date, title, hours, project_id`,
        vals
      );
      if (!r.rows[0]) return null;
      return { id: r.rows[0].id, date: r.rows[0].work_date, title: r.rows[0].title,
        hours: Number(r.rows[0].hours), projectId: r.rows[0].project_id || null };
    });
  }

  async function deleteExtra(userId, extraId) {
    const r = await db.query('DELETE FROM day_extras WHERE id = $1 AND user_id = $2', [extraId, userId]);
    return r.rowCount > 0;
  }

  return { setWorkLog, deleteWorkLog, setDayNotes, addExtra, updateExtra, deleteExtra };
}

module.exports = { createDiaryRepo };
