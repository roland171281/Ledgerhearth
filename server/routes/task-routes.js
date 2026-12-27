'use strict';

const { ERROR_CODES } = require('../errors');
const { sendJson, sendError, readJsonBody, decodeParam } = require('../http');

/** Task CRUD plus task-scoped subtasks, comments and work logs. */
function createTaskRoutes({ store }) {
  async function handle({ req, res, method, pathname, userId, actor, notify }) {
    let m;

    // Tasks
    if (method === 'POST' && pathname === '/api/tasks') {
      const body = await readJsonBody(req);
      const task = await store.createTask(userId, body, actor);
      notify('task:create');
      sendJson(res, 201, task);
      return true;
    }

    if (method === 'GET' && (m = pathname.match(/^\/api\/tasks\/([^/]+)$/))) {
      const task = await store.getTaskById(userId, decodeParam(m[1]));
      if (task) sendJson(res, 200, task);
      else sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
      return true;
    }

    if (method === 'PATCH' && (m = pathname.match(/^\/api\/tasks\/([^/]+)$/))) {
      const body = await readJsonBody(req);
      const task = await store.updateTask(userId, decodeParam(m[1]), body, actor);
      if (!task) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        return true;
      }
      notify('task:update');
      sendJson(res, 200, task);
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/tasks\/([^/]+)$/))) {
      const ok = await store.deleteTask(userId, decodeParam(m[1]), actor);
      if (!ok) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        return true;
      }
      notify('task:delete');
      sendJson(res, 200, { ok: true });
      return true;
    }

    // Subtasks
    if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/subtasks$/))) {
      const body = await readJsonBody(req);
      const sub = await store.addSubtask(userId, decodeParam(m[1]), body, actor);
      if (!sub) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        return true;
      }
      notify('subtask:create');
      sendJson(res, 201, sub);
      return true;
    }

    if (method === 'PUT' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/subtasks\/reorder$/))) {
      const body = await readJsonBody(req);
      const ok = await store.reorderSubtasks(
        userId,
        decodeParam(m[1]),
        Array.isArray(body.ids) ? body.ids : [],
        actor
      );
      if (!ok) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        return true;
      }
      notify('subtask:reorder');
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (method === 'PATCH' && (m = pathname.match(/^\/api\/subtasks\/([^/]+)$/))) {
      const body = await readJsonBody(req);
      const sub = await store.updateSubtask(userId, decodeParam(m[1]), body, actor);
      if (!sub) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Unteraufgabe nicht gefunden');
        return true;
      }
      notify('subtask:update');
      sendJson(res, 200, sub);
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/subtasks\/([^/]+)$/))) {
      const ok = await store.deleteSubtask(userId, decodeParam(m[1]), actor);
      if (!ok) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Unteraufgabe nicht gefunden');
        return true;
      }
      notify('subtask:delete');
      sendJson(res, 200, { ok: true });
      return true;
    }

    // Comments
    if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/comments$/))) {
      const body = await readJsonBody(req);
      const comment = await store.addComment(userId, decodeParam(m[1]), body);
      if (!comment) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        return true;
      }
      notify('comment:create');
      sendJson(res, 201, comment);
      return true;
    }

    if (method === 'PATCH' && (m = pathname.match(/^\/api\/comments\/([^/]+)$/))) {
      const body = await readJsonBody(req);
      const comment = await store.updateComment(userId, decodeParam(m[1]), body);
      if (!comment) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Kommentar nicht gefunden');
        return true;
      }
      notify('comment:update');
      sendJson(res, 200, comment);
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/comments\/([^/]+)$/))) {
      const ok = await store.deleteComment(userId, decodeParam(m[1]));
      if (!ok) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Kommentar nicht gefunden');
        return true;
      }
      notify('comment:delete');
      sendJson(res, 200, { ok: true });
      return true;
    }

    // Work Logs
    if (method === 'PUT' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/work\/([^/]+)$/))) {
      const task = await store.getTaskById(userId, decodeParam(m[1]));
      // Worklogs are personal time tracking, not task editing: every project
      // member (including viewers) may book time on a project task.
      if (!task || !task.capabilities?.worklog) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        return true;
      }
      const body = await readJsonBody(req);
      const workLog = await store.setWorkLog(
        userId,
        decodeParam(m[1]),
        decodeParam(m[2]),
        body.hours || 0,
        actor
      );
      if (!workLog) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        return true;
      }
      notify('work:set');
      sendJson(res, 200, workLog);
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/work\/([^/]+)$/))) {
      const task = await store.getTaskById(userId, decodeParam(m[1]));
      if (!task || !task.capabilities?.worklog) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden');
        return true;
      }
      const ok = await store.deleteWorkLog(userId, decodeParam(m[1]), decodeParam(m[2]), actor);
      notify('work:delete');
      sendJson(res, 200, { ok });
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createTaskRoutes };
