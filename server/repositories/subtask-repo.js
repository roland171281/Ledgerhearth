'use strict';

const { uid } = require('../domain');

/** Subtask CRUD with task-history recording. */
function createSubtaskRepo(db, { history, access = null }) {
  async function addSubtask(userId, taskId, input = {}, actor = 'system') {
    return db.transaction(async (tx) => {
      if (access && !(await access.canEditTask(tx, userId, taskId))) return null;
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
      return { id, title, done, note };
    });
  }

  async function updateSubtask(userId, subId, patch = {}, actor = 'system') {
    return db.transaction(async (tx) => {
      const curR = await tx.query('SELECT task_id FROM subtasks WHERE id = $1', [subId]);
      if (!curR.rows[0]) return null;
      const taskId = curR.rows[0].task_id;
      if (access && !(await access.canEditTask(tx, userId, taskId))) return null;
      const oldSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);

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
        const r = await tx.query('SELECT id, title, done, note FROM subtasks WHERE id = $1', [subId]);
        return r.rows[0] ? { id: r.rows[0].id, title: r.rows[0].title, done: !!r.rows[0].done, note: r.rows[0].note } : null;
      }
      vals.push(subId);
      const r = await tx.query(
        `UPDATE subtasks SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING id, title, done, note`,
        vals
      );
      if (!r.rows[0]) return null;
      const newSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      await history.recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
      return { id: r.rows[0].id, title: r.rows[0].title, done: !!r.rows[0].done, note: r.rows[0].note };
    });
  }

  async function deleteSubtask(userId, subId, actor = 'system') {
    return db.transaction(async (tx) => {
      const curR = await tx.query('SELECT task_id FROM subtasks WHERE id = $1', [subId]);
      if (!curR.rows[0]) return false;
      const taskId = curR.rows[0].task_id;
      if (access && !(await access.canEditTask(tx, userId, taskId))) return false;
      const oldSnap = await history.buildTaskSnapshotTx(tx, userId, taskId);
      const r = await tx.query('DELETE FROM subtasks WHERE id = $1', [subId]);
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
      if (access && !(await access.canEditTask(tx, userId, taskId))) return false;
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
