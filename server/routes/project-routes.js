'use strict';

const { ERROR_CODES } = require('../errors');
const { sendJson, sendError, readJsonBody, decodeParam } = require('../http');

/** Project CRUD plus guarded complete/reopen/archive transitions. */
function createProjectRoutes({ store }) {
  async function handle({ req, res, method, pathname, userId, notify }) {
    if (method === 'GET' && pathname === '/api/projects') {
      sendJson(res, 200, { projects: await store.listProjects(userId) });
      return true;
    }

    if (method === 'POST' && pathname === '/api/projects') {
      const body = await readJsonBody(req);
      const project = await store.createProject(userId, body);
      notify('project:create');
      sendJson(res, 201, project);
      return true;
    }

    let m;
    if (method === 'GET' && (m = pathname.match(/^\/api\/projects\/([^/]+)$/))) {
      const project = await store.getProject(userId, decodeParam(m[1]));
      if (project) sendJson(res, 200, project);
      else sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
      return true;
    }

    if (method === 'PATCH' && (m = pathname.match(/^\/api\/projects\/([^/]+)$/))) {
      const body = await readJsonBody(req);
      const project = await store.updateProject(userId, decodeParam(m[1]), body);
      if (!project) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      notify('project:update');
      sendJson(res, 200, project);
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/projects\/([^/]+)$/))) {
      const info = await store.deleteProject(userId, decodeParam(m[1]));
      if (!info) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      notify('project:delete');
      sendJson(res, 200, { ok: true, ...info });
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/complete$/))) {
      const result = await store.completeProject(userId, decodeParam(m[1]));
      if (!result) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      if (result.blocked) {
        sendJson(res, 409, {
          error: 'Projekt hat noch offene Aufgaben',
          code: ERROR_CODES.PROJECT_HAS_OPEN_TASKS,
          openCount: result.openCount,
        });
        return true;
      }
      if (result.invalidState) {
        sendError(res, 409, ERROR_CODES.PROJECT_NOT_ACTIVE, 'Nur aktive Projekte können abgeschlossen werden');
        return true;
      }
      notify('project:complete');
      sendJson(res, 200, result.project);
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/reopen$/))) {
      const project = await store.reopenProject(userId, decodeParam(m[1]));
      if (!project) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      notify('project:update');
      sendJson(res, 200, project);
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/archive$/))) {
      const project = await store.archiveProject(userId, decodeParam(m[1]));
      if (!project) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      notify('project:update');
      sendJson(res, 200, project);
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createProjectRoutes };
