'use strict';

const { ERROR_CODES, HttpError } = require('../errors');
const { uid } = require('../domain');

/** Task journal comments. */
function createCommentRepo(db, { access = null } = {}) {
  async function addComment(userId, taskId, input = {}) {
    const text = String(input.text || '').trim();
    if (!text) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Leerer Kommentar');
    if (access) {
      if (!(await access.canEditTask(db, userId, taskId))) return null;
    } else {
      const tR = await db.query('SELECT id FROM tasks WHERE id = $1 AND user_id = $2', [taskId, userId]);
      if (tR.rows.length === 0) return null;
    }
    const id = input.id ? String(input.id) : uid('c');
    const createdAt = input.createdAt || new Date().toISOString();
    await db.query(
      'INSERT INTO comments (id, task_id, user_id, text, created_at) VALUES ($1, $2, $3, $4, $5)',
      [id, taskId, userId, text, createdAt]
    );
    return { id, text, createdAt };
  }

  async function updateComment(userId, commentId, input = {}) {
    const text = String(input.text || '').trim();
    if (!text) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Leerer Kommentar');
    const r = await db.query(
      `UPDATE comments SET text = $1
       WHERE id = $2 AND user_id = $3
       RETURNING id, task_id, text, created_at`,
      [text, commentId, userId]
    );
    if (r.rows.length === 0) return null;
    const row = r.rows[0];
    return { id: row.id, taskId: row.task_id, text: row.text, createdAt: row.created_at };
  }

  async function deleteComment(userId, commentId) {
    const r = await db.query('DELETE FROM comments WHERE id = $1 AND user_id = $2', [commentId, userId]);
    return r.rowCount > 0;
  }

  return { addComment, updateComment, deleteComment };
}

module.exports = { createCommentRepo };
