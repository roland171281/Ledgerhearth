'use strict';

const { ERROR_CODES } = require('../errors');
const { sendJson, sendError, readJsonBody, decodeParam } = require('../http');

/** Diary endpoints: day notes and "extras" (work without a task). */
function createDiaryRoutes({ store }) {
  async function handle({ req, res, method, pathname, userId, notify }) {
    let m;

    if (method === 'PUT' && (m = pathname.match(/^\/api\/days\/([^/]+)\/notes$/))) {
      const body = await readJsonBody(req);
      const day = await store.setDayNotes(userId, decodeParam(m[1]), body.notes || '');
      notify('day:notes');
      sendJson(res, 200, day);
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/days\/([^/]+)\/extras$/))) {
      const body = await readJsonBody(req);
      if (body.projectId && !(await store.getProject(userId, String(body.projectId)))) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      const extra = await store.addExtra(userId, decodeParam(m[1]), body);
      notify('extra:create');
      sendJson(res, 201, extra);
      return true;
    }

    if (method === 'PATCH' && (m = pathname.match(/^\/api\/extras\/([^/]+)$/))) {
      const body = await readJsonBody(req);
      if (body.projectId && !(await store.getProject(userId, String(body.projectId)))) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      const extra = await store.updateExtra(userId, decodeParam(m[1]), body);
      if (!extra) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Eintrag nicht gefunden');
        return true;
      }
      notify('extra:update');
      sendJson(res, 200, extra);
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/extras\/([^/]+)$/))) {
      const ok = await store.deleteExtra(userId, decodeParam(m[1]));
      if (!ok) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Eintrag nicht gefunden');
        return true;
      }
      notify('extra:delete');
      sendJson(res, 200, { ok: true });
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createDiaryRoutes };
