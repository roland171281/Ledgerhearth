'use strict';

const { ERROR_CODES } = require('../errors');
const { sendJson, sendError, readJsonBody, decodeParam } = require('../http');

/** Tag registry: create, rename/merge and delete. */
function createTagRoutes({ store }) {
  async function handle({ req, res, method, pathname, userId, notify }) {
    if (method === 'POST' && pathname === '/api/tags') {
      const body = await readJsonBody(req);
      const name = await store.createTag(userId, body.name);
      notify('tag:create');
      sendJson(res, 201, { name });
      return true;
    }

    let m;
    if (method === 'PATCH' && (m = pathname.match(/^\/api\/tags\/([^/]+)$/))) {
      const body = await readJsonBody(req);
      const ok = await store.renameOrMergeTag(userId, decodeParam(m[1]), body.name);
      if (!ok) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Tag nicht gefunden');
        return true;
      }
      notify('tag:rename');
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/tags\/([^/]+)$/))) {
      const ok = await store.deleteTag(userId, decodeParam(m[1]));
      if (!ok) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Tag nicht gefunden');
        return true;
      }
      notify('tag:delete');
      sendJson(res, 200, { ok: true });
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createTagRoutes };
