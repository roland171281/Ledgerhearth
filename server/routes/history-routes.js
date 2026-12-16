'use strict';

const { ERROR_CODES } = require('../errors');
const { sendJson, sendError, readJsonBody, decodeParam } = require('../http');

/** Trac-style task history, revision restore and trash listing. */
function createHistoryRoutes({ store }) {
  async function handle({ req, res, method, pathname, userId, actor, notify }) {
    let m;

    if (method === 'GET' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/history$/))) {
      const taskId = decodeParam(m[1]);
      if (!(await store.getTaskById(userId, taskId))) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        return true;
      }
      const history = await store.getTaskHistory(userId, taskId);
      sendJson(res, 200, { history });
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/restore$/))) {
      const taskId = decodeParam(m[1]);
      const current = await store.getTaskById(userId, taskId);
      if (current) {
        if (current.ownerId !== userId) {
          sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Revision nicht gefunden');
          return true;
        }
      } else {
        const deleted = await store.listDeletedTasks(userId);
        if (!deleted.some((entry) => entry.taskId === taskId)) {
          sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Revision nicht gefunden');
          return true;
        }
      }
      const body = await readJsonBody(req);
      const task = await store.restoreTaskRevision(userId, taskId, body.rev, actor);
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
