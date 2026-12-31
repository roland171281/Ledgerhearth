'use strict';

const { uid } = require('../domain');
const { ERROR_CODES, HttpError } = require('../errors');
const { readImageDimensions, isValidImageDimensions } = require('../services/image-dimensions');

/**
 * Binary images with explicit personal, project, task, or legacy scope.
 * @param {object} db Database client with `query` and `transaction` methods.
 * @param {{ policy: object, lockTaskAccessTx: Function }} dependencies Authorization policy and task lock.
 * @returns {{ saveAttachment: Function, getAttachment: Function }} Attachment persistence methods.
 * @throws {HttpError} Save operations throw stable 403/404 errors when scope authorization fails.
 * @throws {TypeError} When required policy or task-lock dependencies are missing or incomplete.
 */
function createAttachmentRepo(db, { policy, lockTaskAccessTx } = {}) {
  if (typeof policy?.authorize !== 'function' || typeof policy?.taskRow !== 'function' ||
      typeof policy.lockProjectTx !== 'function' || typeof lockTaskAccessTx !== 'function') {
    throw new TypeError('createAttachmentRepo requires the authorization policy and task lock');
  }
  async function insertAttachment(q, userId, input, scopeType) {
    const id = uid('att');
    const cleanMime = String(input.mime || 'application/octet-stream');
    const cleanName = String(input.filename || id);
    const dimensions = readImageDimensions(input.buffer);
    if (dimensions && !isValidImageDimensions(dimensions.width, dimensions.height)) {
      throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Image dimensions exceed supported limits');
    }
    const taskId = scopeType === 'task' ? input.taskId : null;
    const projectId = scopeType === 'project' ? input.projectId : null;
    await q.query(
      'INSERT INTO attachments (id, user_id, project_id, task_id, scope_type, filename, mime, data, width, height, created_at, url_rotated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())',
      [id, userId, projectId, taskId, scopeType, cleanName, cleanMime, input.buffer,
        dimensions?.width ?? null, dimensions?.height ?? null, new Date().toISOString()]
    );
    return { id, filename: cleanName, mime: cleanMime, url: `/api/attachments/${id}`, ...dimensions };
  }

  async function saveAttachment(userId, input) {
    if (input.taskId) {
      return db.transaction(async (tx) => {
        await lockTaskAccessTx(tx, input.taskId, input.projectId);
        const task = await policy.taskRow(tx, input.taskId);
        const canReadTask = task && await policy.authorize(tx, {
          userId, action: 'task.read', resource: { type: 'task', id: input.taskId },
        });
        if (!canReadTask) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        if (input.projectId) {
          const canReadProject = await policy.authorize(tx, {
            userId, action: 'project.read', resource: { type: 'project', id: input.projectId },
          });
          if (!canReadProject) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
          if (task.project_id !== input.projectId) {
            throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Task does not belong to project');
          }
        }
        if (!(await policy.authorize(tx, {
          userId, action: 'task.attachment.upload', resource: { type: 'task', id: input.taskId },
        }))) {
          throw new HttpError(403, ERROR_CODES.FORBIDDEN, 'Keine Berechtigung für diese Aufgabe');
        }
        return insertAttachment(tx, userId, input, 'task');
      });
    }
    if (input.projectId) {
      return db.transaction(async (tx) => {
        await policy.lockProjectTx(tx, input.projectId);
        const canReadProject = await policy.authorize(tx, {
          userId, action: 'project.read', resource: { type: 'project', id: input.projectId },
        });
        if (!canReadProject) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        if (!(await policy.authorize(tx, {
          userId, action: 'project.attachment.upload', resource: { type: 'project', id: input.projectId },
        }))) {
          throw new HttpError(403, ERROR_CODES.FORBIDDEN, 'Keine Berechtigung für dieses Projekt');
        }
        return insertAttachment(tx, userId, input, 'project');
      });
    }
    return insertAttachment(db, userId, input, 'personal');
  }

  async function getAttachment(userId, attachmentId) {
    return db.transaction(async (tx) => {
      const attachmentResult = await tx.query(
        'SELECT id, user_id, scope_type, project_id, task_id FROM attachments WHERE id = $1',
        [attachmentId]
      );
      const attachment = attachmentResult.rows[0];
      if (!attachment) return null;
      let allowed = attachment.scope_type === 'personal' && attachment.user_id === userId;
      if (attachment.scope_type === 'project' && attachment.project_id) {
        await policy.lockProjectTx(tx, attachment.project_id);
        allowed = await policy.authorize(tx, {
          userId, action: 'project.read', resource: { type: 'project', id: attachment.project_id },
        });
      }
      if (attachment.scope_type === 'task' && attachment.task_id) {
        await lockTaskAccessTx(tx, attachment.task_id);
        const task = await policy.taskRow(tx, attachment.task_id);
        if (task) {
          allowed = await policy.authorize(tx, {
            userId, action: 'task.read', resource: { type: 'task', id: attachment.task_id },
          });
        } else {
          const trashAccess = await tx.query(
            `SELECT 1 FROM task_history h
             WHERE h.task_id = $1 AND h.action = 'delete' AND h.user_id = $2
               AND h.trash_restore_eligible = TRUE
               AND NOT EXISTS (SELECT 1 FROM tasks WHERE id = h.task_id)
               AND NOT EXISTS (
                 SELECT 1 FROM task_history h2
                 WHERE h2.task_id = h.task_id AND h2.history_seq > h.history_seq
               )
             LIMIT 1`,
            [attachment.task_id, userId]
          );
          allowed = trashAccess.rows.length > 0;
        }
      }
      if (!allowed) return null;
      const dataResult = await tx.query(
        'SELECT id, filename, mime, data, width, height FROM attachments WHERE id = $1', [attachmentId]
      );
      const row = dataResult.rows[0];
      return row ? {
        id: row.id, filename: row.filename, mime: row.mime, data: Buffer.from(row.data),
        width: row.width ?? null, height: row.height ?? null,
      } : null;
    });
  }

  return { saveAttachment, getAttachment };
}

module.exports = { createAttachmentRepo };
