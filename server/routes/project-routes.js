'use strict';

const { ERROR_CODES } = require('../errors');
const { sendJson, sendError, readJsonBody, decodeParam } = require('../http');
const { createPagesRoutes } = require('./pages-routes');

/** Project CRUD plus guarded complete/reopen/archive transitions. */
function createProjectRoutes({ store }) {
  const pageRoutes = createPagesRoutes({
    store,
    ownerBase: '/api/projects',
    pageBase: '/api/project-pages',
    notifyPrefix: 'project',
    methods: {
      get: 'getProjectPage',
      list: 'listProjectPages',
      create: 'createProjectPage',
      update: 'updateProjectPage',
      remove: 'deleteProjectPage',
      reorder: 'reorderProjectPages',
    },
  });

  async function handle({ req, res, method, pathname, userId, actor, notify }) {
    // Optional project description pages (owners/editors write, members read).
    if (await pageRoutes.handle({ req, res, method, pathname, userId, actor, notify })) return true;

    if (method === 'GET' && pathname === '/api/projects') {
      sendJson(res, 200, { projects: await store.listProjects(userId) });
      return true;
    }

    if (method === 'POST' && pathname === '/api/projects') {
      const body = await readJsonBody(req);
      const project = await store.createProject(userId, body, actor);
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
      const project = await store.updateProject(userId, decodeParam(m[1]), body, actor);
      if (!project) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      notify('project:update');
      sendJson(res, 200, project);
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/projects\/([^/]+)$/))) {
      const info = await store.deleteProject(userId, decodeParam(m[1]), actor);
      if (!info) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      notify('project:delete');
      sendJson(res, 200, { ok: true, ...info });
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/complete$/))) {
      const result = await store.completeProject(userId, decodeParam(m[1]), actor);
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
      const project = await store.reopenProject(userId, decodeParam(m[1]), actor);
      if (!project) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      notify('project:update');
      sendJson(res, 200, project);
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/archive$/))) {
      const project = await store.archiveProject(userId, decodeParam(m[1]), actor);
      if (!project) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      notify('project:update');
      sendJson(res, 200, project);
      return true;
    }

    if (method === 'GET' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/history$/))) {
      const projectId = decodeParam(m[1]);
      if (!(await store.getProject(userId, projectId))) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      const history = await store.getProjectHistory(userId, projectId);
      if (!history) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      sendJson(res, 200, { history });
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/comments$/))) {
      const body = await readJsonBody(req);
      const comment = await store.addProjectComment(userId, decodeParam(m[1]), body);
      if (!comment) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      notify('project:comment');
      sendJson(res, 201, comment);
      return true;
    }

    if (method === 'PATCH' && (m = pathname.match(/^\/api\/project-comments\/([^/]+)$/))) {
      const body = await readJsonBody(req);
      const comment = await store.updateProjectComment(userId, decodeParam(m[1]), body);
      if (!comment) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Kommentar nicht gefunden');
        return true;
      }
      notify('project:comment');
      sendJson(res, 200, comment);
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/project-comments\/([^/]+)$/))) {
      const ok = await store.deleteProjectComment(userId, decodeParam(m[1]));
      if (!ok) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Kommentar nicht gefunden');
        return true;
      }
      notify('project:comment');
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (method === 'GET' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/members$/))) {
      const members = await store.listMembers(userId, decodeParam(m[1]));
      if (!members) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
        return true;
      }
      sendJson(res, 200, { members });
      return true;
    }

    if (method === 'GET' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/share-candidates$/))) {
      const candidates = await store.listShareCandidates(userId, decodeParam(m[1]));
      sendJson(res, 200, { candidates });
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/members$/))) {
      const body = await readJsonBody(req);
      const member = await store.addMember(userId, decodeParam(m[1]), body);
      notify('project:update');
      sendJson(res, 201, member);
      return true;
    }

    if (method === 'PATCH' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/members\/([^/]+)$/))) {
      const body = await readJsonBody(req);
      const member = await store.updateMember(userId, decodeParam(m[1]), decodeParam(m[2]), body);
      if (!member) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Mitglied nicht gefunden');
        return true;
      }
      notify('project:update');
      sendJson(res, 200, member);
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/projects\/([^/]+)\/members\/([^/]+)$/))) {
      const ok = await store.removeMember(userId, decodeParam(m[1]), decodeParam(m[2]));
      if (!ok) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Mitglied nicht gefunden');
        return true;
      }
      notify('project:update');
      sendJson(res, 200, { ok: true });
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createProjectRoutes };
