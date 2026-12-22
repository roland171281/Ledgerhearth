'use strict';

/** Internal-link HTTP routes. */

const { ERROR_CODES } = require('../errors');
const { sendJson, sendError } = require('../http');

/** Read-only HTTP API for internal-link target search and backlink queries. */
function createLinkRoutes({ store }) {
  async function handle({ res, method, pathname, url, userId }) {
    if (method !== 'GET') return false;

    if (pathname === '/api/link-targets/resolve') {
      const target = await store.resolveLinkTarget(
        userId,
        url.searchParams.get('type') || '',
        url.searchParams.get('id') || ''
      );
      if (!target) sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Linkziel nicht gefunden');
      else sendJson(res, 200, { target });
      return true;
    }

    if (pathname === '/api/link-targets') {
      const rawTypes = String(url.searchParams.get('types') || '').trim();
      const types = rawTypes ? rawTypes.split(',').map((value) => value.trim()).filter(Boolean) : null;
      const targets = await store.listLinkTargets(userId, {
        q: url.searchParams.get('q') || '',
        types,
        limit: url.searchParams.get('limit') || 20,
      });
      sendJson(res, 200, { targets });
      return true;
    }

    if (pathname === '/api/links/backlinks') {
      const links = await store.listBacklinks(
        userId,
        url.searchParams.get('toType') || '',
        url.searchParams.get('toId') || ''
      );
      if (!links) sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Linkziel nicht gefunden');
      else sendJson(res, 200, { links });
      return true;
    }

    if (pathname === '/api/links') {
      const links = await store.listForwardLinks(
        userId,
        url.searchParams.get('fromType') || '',
        url.searchParams.get('fromId') || ''
      );
      if (!links) sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Link-Quelle nicht gefunden');
      else sendJson(res, 200, { links });
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createLinkRoutes };
