'use strict';

const { sendJson, sendError, readJsonBody, decodeParam } = require('../http');
const { ERROR_CODES } = require('../errors');

function escapeRe(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Reusable HTTP surface for an owner-scoped page collection.
 *
 * Mounted for project description pages today; another owner type only needs
 * its own base paths + store method names.
 */
function createPagesRoutes({
  store,
  ownerBase,
  pageBase,
  methods,
  notifyPrefix = 'pages',
}) {
  const ownerRe = new RegExp(`^${escapeRe(ownerBase)}/([^/]+)/pages$`);
  const orderRe = new RegExp(`^${escapeRe(ownerBase)}/([^/]+)/pages/order$`);
  const pageRe = new RegExp(`^${escapeRe(pageBase)}/([^/]+)$`);

  async function handle({ req, res, method, pathname, userId, actor, notify }) {
    let m;

    if (method === 'GET' && (m = pathname.match(ownerRe))) {
      const pages = await store[methods.list](userId, decodeParam(m[1]));
      sendJson(res, 200, { pages });
      return true;
    }

    if (method === 'POST' && (m = pathname.match(ownerRe))) {
      const body = await readJsonBody(req);
      const page = await store[methods.create](userId, decodeParam(m[1]), body, actor);
      notify(`${notifyPrefix}:update`);
      sendJson(res, 201, page);
      return true;
    }

    if (method === 'PATCH' && (m = pathname.match(orderRe))) {
      const body = await readJsonBody(req);
      const pages = await store[methods.reorder](userId, decodeParam(m[1]), body.ids, actor);
      notify(`${notifyPrefix}:update`);
      sendJson(res, 200, { pages });
      return true;
    }

    if (method === 'GET' && (m = pathname.match(pageRe))) {
      const page = await store[methods.get](userId, decodeParam(m[1]));
      if (!page) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Seite nicht gefunden');
        return true;
      }
      sendJson(res, 200, page);
      return true;
    }

    if (method === 'PATCH' && (m = pathname.match(pageRe))) {
      const body = await readJsonBody(req);
      const page = await store[methods.update](userId, decodeParam(m[1]), body, actor);
      notify(`${notifyPrefix}:update`);
      sendJson(res, 200, page);
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(pageRe))) {
      const ok = await store[methods.remove](userId, decodeParam(m[1]), actor);
      if (!ok) {
        sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Seite nicht gefunden');
        return true;
      }
      notify(`${notifyPrefix}:update`);
      sendJson(res, 200, { ok: true });
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createPagesRoutes };
