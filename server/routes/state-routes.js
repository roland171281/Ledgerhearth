'use strict';

const { sendJson, sendError } = require('../http');
const { ERROR_CODES } = require('../errors');

/** Whole-state bootstrap and SSE live-sync stream. */
function createStateRoutes({ store, sse, auth }) {
  async function handle({ req, res, url, method, pathname, userId, session }) {
    if (method === 'GET' && pathname === '/api/events') {
      const clientId = String(url.searchParams.get('clientId') || '');
      if (req.aborted || req.destroyed || res.destroyed || res.writableEnded) return true;
      const subscription = sse.beginSubscription(userId);
      const disconnected = { value: false };
      const markDisconnected = () => { disconnected.value = true; };
      res.once('close', markDisconnected);
      req.once('aborted', markDisconnected);
      try {
        const current = await auth.authenticateRequest(req);
        const currentSession = current && current.user.id === userId && current.authType === session?.authType &&
          Number(current.user.session_version || 0) === Number(session?.user?.session_version || 0);
        if (disconnected.value || req.aborted || req.destroyed || res.destroyed || res.writableEnded) return true;
        if (!currentSession ||
            !sse.subscribe(req, res, userId, clientId, subscription)) {
          sendError(res, 401, ERROR_CODES.AUTH_REQUIRED, 'Nicht angemeldet');
          return true;
        }
      } finally {
        res.removeListener('close', markDisconnected);
        req.removeListener('aborted', markDisconnected);
        sse.finishSubscription(subscription);
      }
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
