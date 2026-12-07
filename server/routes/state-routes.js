'use strict';

const { sendJson } = require('../http');

/** Whole-state bootstrap and SSE live-sync stream. */
function createStateRoutes({ store, sse }) {
  async function handle({ req, res, url, method, pathname, userId }) {
    if (method === 'GET' && pathname === '/api/events') {
      const clientId = String(url.searchParams.get('clientId') || '');
      sse.subscribe(req, res, userId, clientId);
      return true;
    }

    if (method === 'GET' && pathname === '/api/state') {
      const state = await store.getState(userId);
      sendJson(res, 200, state);
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createStateRoutes };
