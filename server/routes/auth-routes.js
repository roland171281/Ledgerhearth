'use strict';

const { ERROR_CODES } = require('../errors');
const { sendJson, sendError, readJsonBody, decodeParam } = require('../http');

/** Public auth endpoints (session/setup/login/logout) and protected account endpoints. */
function createAuthRoutes({ store, auth, sse, enforceAuthRateLimit }) {
  async function handlePublic({ req, res, method, pathname }) {
    if (method === 'GET' && pathname === '/api/auth/session') {
      const session = await auth.authenticateRequest(req);
      if (session) {
        sendJson(res, 200, { authenticated: true, user: session.user, needsSetup: false });
        return true;
      }
      const totalUsers = await store.countUsers();
      sendJson(res, 200, { authenticated: false, needsSetup: totalUsers === 0 });
      return true;
    }

    if (method === 'POST' && pathname === '/api/auth/setup') {
      enforceAuthRateLimit(req);
      const totalUsers = await store.countUsers();
      if (totalUsers > 0) {
        sendError(res, 403, ERROR_CODES.SETUP_ALREADY_DONE, 'Ersteinrichtung bereits abgeschlossen');
        return true;
      }
      const body = await readJsonBody(req);
      const user = await store.createInitialAdmin({
        username: body.username,
        displayName: body.displayName || body.username,
        password: body.password,
      });
      if (!user) {
        sendError(res, 403, ERROR_CODES.SETUP_ALREADY_DONE, 'Ersteinrichtung bereits abgeschlossen');
        return true;
      }
      const cookie = auth.formatSessionCookie(req, user.id, user.session_version);
      sendJson(res, 201, { user }, { 'Set-Cookie': cookie });
      return true;
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      enforceAuthRateLimit(req);
      const body = await readJsonBody(req);
      const user = await store.verifyUserCredentials(body.username, body.password);
      if (!user) {
        sendError(res, 401, ERROR_CODES.INVALID_CREDENTIALS, 'Benutzername oder Passwort falsch');
        return true;
      }
      const cookie = auth.formatSessionCookie(req, user.id, user.session_version);
      sendJson(res, 200, { user }, { 'Set-Cookie': cookie });
      return true;
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      sendJson(res, 200, { ok: true }, { 'Set-Cookie': auth.formatClearSessionCookie(req) });
      return true;
    }

    return false;
  }

  async function handleProtected({ req, res, method, pathname, userId, session }) {
    if (method === 'POST' && pathname === '/api/auth/password') {
      const body = await readJsonBody(req);
      const user = await store.changeUserPassword(userId, body.oldPassword, body.newPassword);
      sse.closeUser(userId);
      const cookie = auth.formatSessionCookie(req, user.id, user.session_version);
      sendJson(res, 200, { ok: true, user }, { 'Set-Cookie': cookie });
      return true;
    }

    if (method === 'POST' && pathname === '/api/auth/logout-all') {
      await store.revokeUserSessions(userId);
      sse.closeUser(userId);
      sendJson(res, 200, { ok: true }, { 'Set-Cookie': auth.formatClearSessionCookie(req) });
      return true;
    }

    if (method === 'PATCH' && pathname === '/api/auth/preferences') {
      const body = await readJsonBody(req);
      const user = await store.updateUserPreferences(userId, body);
      sendJson(res, 200, { user });
      return true;
    }

    if (method === 'GET' && pathname === '/api/auth/tokens') {
      const tokens = await store.listApiTokens(userId);
      sendJson(res, 200, { tokens });
      return true;
    }

    if (method === 'POST' && pathname === '/api/auth/tokens') {
      const body = await readJsonBody(req);
      const created = await store.createApiToken(userId, body.label || 'MCP', session.user.session_version, session.tokenId);
      sendJson(res, 201, created);
      return true;
    }

    let m;
    if (method === 'DELETE' && (m = pathname.match(/^\/api\/auth\/tokens\/([^/]+)$/))) {
      const ok = await store.deleteApiToken(userId, decodeParam(m[1]));
      if (ok) {
        sse.closeUser(userId);
        sendJson(res, 200, { ok: true });
      }
      else sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Token nicht gefunden');
      return true;
    }

    return false;
  }

  return { handlePublic, handleProtected };
}

module.exports = { createAuthRoutes };
