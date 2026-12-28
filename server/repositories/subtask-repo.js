'use strict';

const { uid } = require('../domain');
const { createHistoryDocumentProjector } = require('./history-document-projection');

/**
 * Create task-scoped subtask operations with history and authorization.
 * @param {object} db Transaction-capable database client.
 * @param {object} options Repository dependencies.
 * @param {object} options.history Task history service.
 * @param {object} options.policy Mandatory authorization policy.
 * @returns {object} Subtask repository methods.
 * @throws {TypeError} When the authorization policy is missing or incomplete.
 */
function createSubtaskRepo(db, { history, policy, lockTaskAccessTx, links = null, preservation = null }) {
  if (typeof policy?.authorize !== 'function' || typeof lockTaskAccessTx !== 'function') {
    throw new TypeError('createSubtaskRepo requires the authorization policy');
  }
  const projectNote = createHistoryDocumentProjector(links, preservation).projectNote;
  async function projectSubtask(q, userId, row) {
    const projected = typeof links?.resolveLinkTargetFor === 'function'
      ? await projectNote(q, userId, `subtask:${row.id}:note`, row.note || '')
      : { note: row.note || '', preservationToken: null };
    const result = { id: row.id, title: row.title, done: !!row.done, note: projected.note };
    if (projected.preservationToken) result.notePreservationToken = projected.preservationToken;
    return result;
  }
  async function authorizeSubtaskAction(tx, userId, taskId, action) {
    await lockTaskAccessTx(tx, taskId);
    return policy.authorize(tx, {
      userId, action, resource: { type: 'task', id: taskId },
    });
  }
  async function addSubtask(userId, taskId, input = {}, actor = 'system') {
    return db.transaction(async (tx) => {
      if (!(await authorizeSubtaskAction(tx, userId, taskId, 'subtask.create'))) return null;
      const oldSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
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
      const newSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      await history.recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
      return projectSubtask(tx, userId, { id, title, done, note });
    });
  }

  async function updateSubtask(userId, subId, patch = {}, actor = 'system') {
    return db.transaction(async (tx) => {
      const curR = await tx.query('SELECT task_id FROM subtasks WHERE id = $1', [subId]);
      if (!curR.rows[0]) return null;
      const taskId = curR.rows[0].task_id;
      if (!(await authorizeSubtaskAction(tx, userId, taskId, 'subtask.update'))) return null;
      const oldSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);

      const sets = [];
      const vals = [];
      const addSet = (col, val) => {
        vals.push(val);
        sets.push(`${col} = $${vals.length}`);
      };
      if (patch.title !== undefined) addSet('title', String(patch.title));
      if (patch.done !== undefined) addSet('done', !!patch.done);
      if (patch.note !== undefined) {
        const submitted = String(patch.note);
        const restored = preservation?.restore(userId, `subtask:${subId}:note`, submitted, patch.notePreservationToken);
        addSet('note', typeof restored === 'string' ? restored : submitted);
      }
      if (!sets.length) {
        const r = await tx.query('SELECT id, title, done, note FROM subtasks WHERE id = $1 AND task_id = $2', [subId, taskId]);
        return r.rows[0] ? projectSubtask(tx, userId, r.rows[0]) : null;
      }
      vals.push(subId);
      vals.push(taskId);
      const r = await tx.query(
        `UPDATE subtasks SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND task_id = $${vals.length} RETURNING id, title, done, note`,
        vals
      );
      if (!r.rows[0]) return null;
      const newSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      await history.recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
      return projectSubtask(tx, userId, r.rows[0]);
    });
  }

  async function deleteSubtask(userId, subId, actor = 'system') {
    return db.transaction(async (tx) => {
      const curR = await tx.query('SELECT task_id FROM subtasks WHERE id = $1', [subId]);
      if (!curR.rows[0]) return false;
      const taskId = curR.rows[0].task_id;
      if (!(await authorizeSubtaskAction(tx, userId, taskId, 'subtask.delete'))) return false;
      const oldSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      const r = await tx.query('DELETE FROM subtasks WHERE id = $1 AND task_id = $2', [subId, taskId]);
      if (r.rowCount > 0) {
        const newSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
        await history.recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
        return true;
      }
      return false;
    });
  }

  async function reorderSubtasks(userId, taskId, orderedIds = [], actor = 'system') {
    return db.transaction(async (tx) => {
      if (!(await authorizeSubtaskAction(tx, userId, taskId, 'subtask.reorder'))) return false;
      const oldSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      if (!oldSnap) return false;
      for (let i = 0; i < orderedIds.length; i++) {
        await tx.query(
          'UPDATE subtasks SET position = $1 WHERE id = $2 AND task_id = $3',
          [i, String(orderedIds[i]), taskId]
        );
      }
      const newSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      await history.recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
      return true;
    });
  }

  return { addSubtask, updateSubtask, deleteSubtask, reorderSubtasks };
}

module.exports = { createSubtaskRepo };
