'use strict';

const { uid } = require('../domain');

/** Binary image attachments stored in PostgreSQL. */
function createAttachmentRepo(db) {
  async function saveAttachment(userId, { filename, mime, buffer, projectId = null }) {
    const id = uid('att');
    const cleanMime = String(mime || 'application/octet-stream');
    const cleanName = String(filename || id);
    const now = new Date().toISOString();
    await db.query(
      'INSERT INTO attachments (id, user_id, project_id, filename, mime, data, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [id, userId, projectId, cleanName, cleanMime, buffer, now]
    );
    return { id, filename: cleanName, mime: cleanMime, url: `/api/attachments/${id}` };
  }

  async function getAttachment(userId, attachmentId) {
    const r = await db.query(
      `SELECT id, filename, mime, data FROM attachments
       WHERE id = $1 AND (user_id = $2 OR project_id IN (SELECT project_id FROM project_members WHERE user_id = $2))`,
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

  return { saveAttachment, getAttachment };
}

module.exports = { createAttachmentRepo };
