'use strict';

const { ERROR_CODES } = require('../errors');
const { sendJson, sendError, readJsonBody, decodeParam } = require('../http');

/** Trac-style task history, revision restore and trash listing. */
function createHistoryRoutes({ store }) {
  async function handle({ req, res, method, pathname, userId, actor, notify }) {
    let m;

    if (method === 'GET' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/history$/))) {
      const history = await store.getTaskHistory(userId, decodeParam(m[1]));
      sendJson(res, 200, { history });
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/restore$/))) {
      const body = await readJsonBody(req);
      const task = await store.restoreTaskRevision(userId, decodeParam(m[1]), body.rev, actor);
      if (!task) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Revision nicht gefunden');
        return true;
      }
      notify('task:restore');
      sendJson(res, 200, task);
      return true;
    }

    if (method === 'GET' && pathname === '/api/trash') {
      const deleted = await store.listDeletedTasks(userId);
      sendJson(res, 200, { deleted });
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createHistoryRoutes };
