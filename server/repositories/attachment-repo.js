'use strict';

const { uid } = require('../domain');
const { ERROR_CODES, HttpError } = require('../errors');

/**
 * Binary images with explicit personal, project, task, or legacy scope.
 * @param {object} db Database client with `query` and `transaction` methods.
 * @param {{ access?: object, lockTaskAccessTx?: Function }} dependencies Authorization services.
 * @returns {{ saveAttachment: Function, getAttachment: Function }} Attachment persistence methods.
 * @throws {HttpError} Save operations throw stable 403/404 errors when scope authorization fails.
 */
function createAttachmentRepo(db, { access = null, lockTaskAccessTx = null } = {}) {
  async function insertAttachment(q, userId, input, scopeType) {
    const id = uid('att');
    const cleanMime = String(input.mime || 'application/octet-stream');
    const cleanName = String(input.filename || id);
    const taskId = scopeType === 'task' ? input.taskId : null;
    const projectId = scopeType === 'project' ? input.projectId : null;
    await q.query(
      'INSERT INTO attachments (id, user_id, project_id, task_id, scope_type, filename, mime, data, created_at, url_rotated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())',
      [id, userId, projectId, taskId, scopeType, cleanName, cleanMime, input.buffer, new Date().toISOString()]
    );
    return { id, filename: cleanName, mime: cleanMime, url: `/api/attachments/${id}` };
  }

  async function saveAttachment(userId, input) {
    if (input.taskId) {
      if (!access || !lockTaskAccessTx) throw new Error('Task attachment authorization is unavailable');
      return db.transaction(async (tx) => {
        await lockTaskAccessTx(tx, input.taskId, input.projectId);
        const task = await access.taskRow(tx, input.taskId);
        if (!task) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        if (!(await access.canEditTask(tx, userId, input.taskId)) ||
            (input.projectId && task.project_id !== input.projectId)) {
          throw new HttpError(403, ERROR_CODES.FORBIDDEN, 'Keine Berechtigung für diese Aufgabe');
        }
        return insertAttachment(tx, userId, input, 'task');
      });
    }
    if (input.projectId) {
      if (!access) throw new Error('Project attachment authorization is unavailable');
      return db.transaction(async (tx) => {
        await access.lockProjectTx(tx, input.projectId);
        const role = await access.roleFor(tx, userId, input.projectId);
        if (role !== 'owner' && role !== 'editor') {
          throw new HttpError(403, ERROR_CODES.FORBIDDEN, 'Keine Berechtigung für dieses Projekt');
        }
        return insertAttachment(tx, userId, input, 'project');
      });
    }
    return insertAttachment(db, userId, input, 'personal');
  }

  async function getAttachment(userId, attachmentId) {
    const r = await db.query(
      `SELECT id, filename, mime, data FROM attachments
       WHERE id = $1 AND (
         (scope_type = 'personal' AND user_id = $2)
         OR (scope_type = 'project' AND project_id IN (
           SELECT project_id FROM project_members WHERE user_id = $2
         ))
         OR (scope_type = 'task' AND (
           EXISTS (
             SELECT 1 FROM tasks t
             WHERE t.id = attachments.task_id
               AND (COALESCE(t.owner_id, t.user_id) = $2 OR t.project_id IN (
                 SELECT project_id FROM project_members WHERE user_id = $2
               ))
           )
           OR EXISTS (
             SELECT 1 FROM task_history h
             WHERE h.task_id = attachments.task_id AND h.action = 'delete'
               AND h.user_id = $2 AND NOT EXISTS (SELECT 1 FROM tasks WHERE id = h.task_id)
               AND NOT EXISTS (
                 SELECT 1 FROM task_history h2
                 WHERE h2.task_id = h.task_id AND h2.history_seq > h.history_seq
               )
           )
         ))
       )`,
      [attachmentId, userId]
    );
    if (!r.rows[0]) return null;
    const row = r.rows[0];
    return { id: row.id, filename: row.filename, mime: row.mime, data: Buffer.from(row.data) };
  }

  return { saveAttachment, getAttachment };
}

module.exports = { createAttachmentRepo };
