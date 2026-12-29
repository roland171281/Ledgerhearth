'use strict';

const { ERROR_CODES, HttpError } = require('../errors');
const { uid } = require('../domain');

/**
 * Create task-comment operations guarded by current task write access.
 * @param {object} db Transaction-capable database client.
 * @param {object} options Repository dependencies.
 * @param {object} options.policy Mandatory authorization policy.
 * @returns {object} Task-comment repository methods.
 * @throws {TypeError} When the authorization policy is missing or incomplete.
 */
function createCommentRepo(db, { policy, lockTaskAccessTx } = {}) {
  if (typeof policy?.authorize !== 'function' || typeof lockTaskAccessTx !== 'function') {
    throw new TypeError('createCommentRepo requires the authorization policy');
  }
  async function authorizeCommentAction(tx, userId, taskId, action) {
    await lockTaskAccessTx(tx, taskId);
    return policy.authorize(tx, {
      userId, action, resource: { type: 'task', id: taskId },
    });
  }
  async function addComment(userId, taskId, input = {}) {
    const text = String(input.text || '').trim();
    if (!text) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Leerer Kommentar');
    return db.transaction(async (tx) => {
      if (!(await authorizeCommentAction(tx, userId, taskId, 'task.comment.create'))) return null;
      const id = input.id ? String(input.id) : uid('c');
      const createdAt = input.createdAt || new Date().toISOString();
      await tx.query(
        'INSERT INTO comments (id, task_id, user_id, text, created_at) VALUES ($1, $2, $3, $4, $5)',
        [id, taskId, userId, text, createdAt]
      );
      return { id, text, createdAt };
    });
  }

  async function updateComment(userId, commentId, input = {}) {
    const text = String(input.text || '').trim();
    if (!text) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Leerer Kommentar');
    return db.transaction(async (tx) => {
      const current = await tx.query('SELECT task_id FROM comments WHERE id = $1 AND user_id = $2', [commentId, userId]);
      const taskId = current.rows[0]?.task_id;
      if (!taskId || !(await authorizeCommentAction(tx, userId, taskId, 'task.comment.update'))) return null;
      const r = await tx.query(
        `UPDATE comments SET text = $1
         WHERE id = $2 AND user_id = $3 AND task_id = $4
         RETURNING id, task_id, text, created_at`,
        [text, commentId, userId, taskId]
      );
      const row = r.rows[0];
      return row ? { id: row.id, taskId: row.task_id, text: row.text, createdAt: row.created_at } : null;
    });
  }

  async function deleteComment(userId, commentId) {
    return db.transaction(async (tx) => {
      const current = await tx.query('SELECT task_id FROM comments WHERE id = $1 AND user_id = $2', [commentId, userId]);
      const taskId = current.rows[0]?.task_id;
      if (!taskId || !(await authorizeCommentAction(tx, userId, taskId, 'task.comment.delete'))) return false;
      const r = await tx.query(
        'DELETE FROM comments WHERE id = $1 AND user_id = $2 AND task_id = $3',
        [commentId, userId, taskId]
      );
      return r.rowCount > 0;
    });
  }

  return { addComment, updateComment, deleteComment };
}

module.exports = { createCommentRepo };
