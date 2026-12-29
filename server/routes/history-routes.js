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
      let deleted = null;
      if (current) {
        if (!current.capabilities?.restoreHistory) {
          sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Revision nicht gefunden');
          return true;
        }
      } else {
        deleted = (await store.listDeletedTasks(userId)).find((entry) => entry.taskId === taskId);
        if (!deleted) {
          sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Revision nicht gefunden');
          return true;
        }
      }
      const body = await readJsonBody(req);
      const hasHistoryId = Object.hasOwn(body, 'historyId');
      const hasRev = Object.hasOwn(body, 'rev');
      if (hasHistoryId === hasRev || (hasHistoryId && (typeof body.historyId !== 'string' || !body.historyId.trim())) ||
          (hasRev && (!Number.isInteger(body.rev) || body.rev < 1))) {
        sendError(res, 400, ERROR_CODES.VALIDATION_ERROR, 'Genau ein gültiger Revisionsbezeichner ist erforderlich');
        return true;
      }
      const selector = hasHistoryId ? { historyId: body.historyId } : { rev: body.rev };
      if (deleted && ((hasHistoryId && body.historyId !== deleted.historyId) || (hasRev && body.rev !== deleted.rev))) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Revision nicht gefunden');
        return true;
      }
      if (deleted && hasRev && !deleted.legacyRevEligible) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Revision nicht gefunden');
        return true;
      }
      const task = await store.restoreTaskRevision(userId, taskId, selector, actor);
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

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/trash\/([^/]+)$/))) {
      const taskId = decodeParam(m[1]);
      if (!(await store.purgeTask(userId, taskId))) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        return true;
      }
      notify('task:purge');
      sendJson(res, 200, { ok: true });
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createHistoryRoutes };
