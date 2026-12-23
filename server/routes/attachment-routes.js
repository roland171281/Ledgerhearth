'use strict';

const { ERROR_CODES } = require('../errors');
const { sendJson, sendError, readJsonBody, decodeParam } = require('../http');

const ALLOWED_IMAGE_MIMES = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/gif', '.gif'],
  ['image/webp', '.webp'],
  ['image/svg+xml', '.svg'],
]);

/** Image attachments: JSON base64 upload and binary download. */
function createAttachmentRoutes({ store }) {
  async function handle({ req, res, method, pathname, userId }) {
    let m;

    // Up to 15 MB JSON body (~10 MB image).
    if (method === 'POST' && pathname === '/api/attachments') {
      const body = await readJsonBody(req, 15 * 1024 * 1024);
      const mime = String(body.mime || '').toLowerCase();
      const ext = ALLOWED_IMAGE_MIMES.get(mime);
      if (!ext) {
        sendError(res, 400, ERROR_CODES.UNSUPPORTED_MEDIA_TYPE, 'Unsupported image type: ' + mime);
        return true;
      }
      const b64 = String(body.base64 || '');
      if (!b64) {
        sendError(res, 400, ERROR_CODES.VALIDATION_ERROR, 'Leere Bilddaten');
        return true;
      }
      const buffer = Buffer.from(b64, 'base64');
      const filename = body.filename || `img-${Date.now()}${ext}`;
      const projectId = body.projectId ? String(body.projectId) : null;
      const taskId = body.taskId ? String(body.taskId) : null;
      if (projectId) {
        const project = await store.getProject(userId, projectId);
        const task = taskId ? await store.getTaskById(userId, taskId) : null;
        const canAttachToOwnedTask = task && task.projectId === projectId
          && ['owner', 'editor'].includes(task.accessRole);
        if (!project || (!['owner', 'editor'].includes(project.role) && !canAttachToOwnedTask)) {
          sendError(res, 403, ERROR_CODES.FORBIDDEN, 'Keine Berechtigung für dieses Projekt');
          return true;
        }
      }
      const saved = await store.saveAttachment(userId, { filename, mime, buffer, projectId });
      sendJson(res, 201, saved);
      return true;
    }

    if (method === 'GET' && (m = pathname.match(/^\/api\/attachments\/([^/]+)$/))) {
      const att = await store.getAttachment(userId, decodeParam(m[1]));
      if (!att) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Anhang nicht gefunden');
        return true;
      }
      res.writeHead(200, {
        'Content-Type': att.mime,
        'Content-Length': att.data.length,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      });
      res.end(att.data);
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createAttachmentRoutes };
