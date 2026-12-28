'use strict';

const http = require('http');
const crypto = require('node:crypto');
const { createStore } = require('./store');
const { createAuthManager } = require('./auth');
const { createSseHub } = require('./sse');
const { createRateLimiter } = require('./auth/rate-limit');
const { ERROR_CODES, HttpError } = require('./errors');
const { sendJson, sendError, applySecurityHeaders } = require('./http');
const { createAuthRoutes } = require('./routes/auth-routes');
const { createAdminRoutes } = require('./routes/admin-routes');
const { createStateRoutes } = require('./routes/state-routes');
const { createTaskRoutes } = require('./routes/task-routes');
const { createHistoryRoutes } = require('./routes/history-routes');
const { createDiaryRoutes } = require('./routes/diary-routes');
const { createTagRoutes } = require('./routes/tag-routes');
const { createProjectRoutes } = require('./routes/project-routes');
const { createAttachmentRoutes } = require('./routes/attachment-routes');
const { createLinkRoutes } = require('./routes/link-routes');
const { createSearchRoutes } = require('./routes/search-routes');
const { createMcpHttpRoutes } = require('../mcp/http');
const { serveStatic } = require('./router');
const { getVersionInfo } = require('./version');
const { createUpdateChecker } = require('./update-check');
const { createSystemStatus } = require('./system-status');
const { createUpgradeClient } = require('./upgrade-client');

function createApp({ db, sessionSecret, cookieSecure, trustProxy, loginRateLimit, updateChecker, systemStatus, upgradeClient } = {}) {
  const activeSessionSecret = sessionSecret || process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
  const store = createStore(db, { documentSecret: activeSessionSecret });
  // Safe by default: only trust proxy headers when explicitly enabled.
  const trustProxyEnabled = trustProxy === undefined
    ? process.env.TRUST_PROXY === 'true'
    : trustProxy === true || trustProxy === 'true';
  const auth = createAuthManager(store, { sessionSecret: activeSessionSecret, cookieSecure, trustProxy: trustProxyEnabled });
  const sse = createSseHub();
  const authRateLimiter = createRateLimiter(loginRateLimit || { windowMs: 60_000, max: 10 });
  const mcpRateLimiter = createRateLimiter({ windowMs: 60_000, max: 120 });
  const upgradeRateLimiter = createRateLimiter({ windowMs: 60_000, max: 10 });

  function clientKey(req) {
    if (trustProxyEnabled) {
      const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (forwarded) return forwarded;
    }
    return req.socket.remoteAddress || 'unknown';
  }

  function enforceAuthRateLimit(req) {
    if (!authRateLimiter.check(clientKey(req))) {
      throw new HttpError(
        429,
        ERROR_CODES.RATE_LIMITED,
        'Zu viele Anmeldeversuche. Bitte später erneut versuchen.'
      );
    }
  }

  function notifyChange(req) {
    const clientId = String(req.headers['x-client-id'] || '');
    // Global refresh signals contain no resource or mutation details.
    sse.broadcastAll('data-changed', { ts: Date.now() }, clientId);
  }

  const authRoutes = createAuthRoutes({ store, auth, sse, enforceAuthRateLimit });
  const activeUpdateChecker = updateChecker || createUpdateChecker();
  const activeSystemStatus = systemStatus || createSystemStatus();
  const activeUpgradeClient = upgradeClient || createUpgradeClient();
  const adminRoutes = createAdminRoutes({
    store,
    policy: store,
    db,
    sse,
    updateChecker: activeUpdateChecker,
    systemStatus: activeSystemStatus,
    upgradeClient: activeUpgradeClient,
    enforceUpgradeRateLimit: (req) => {
      if (!upgradeRateLimiter.check(clientKey(req))) {
        throw new HttpError(429, ERROR_CODES.RATE_LIMITED, 'Zu viele Upgrade-Versuche. Bitte später erneut versuchen.');
      }
    },
  });
  const stateRoutes = createStateRoutes({ store, sse, auth });
  const taskRoutes = createTaskRoutes({ store });
  const historyRoutes = createHistoryRoutes({ store });
  const diaryRoutes = createDiaryRoutes({ store });
  const tagRoutes = createTagRoutes({ store });
  const projectRoutes = createProjectRoutes({ store });
  const attachmentRoutes = createAttachmentRoutes({ store });
  const linkRoutes = createLinkRoutes({ store });
  const searchRoutes = createSearchRoutes({ store });
  const mcpRoutes = createMcpHttpRoutes({
    internalApiBase: () => {
      const addr = server.address();
      return `http://127.0.0.1:${addr && addr.port ? addr.port : (process.env.PORT || 3000)}`;
    },
    onToolCall: ({ user, name }) => console.info(`[mcp] ${user.username}: ${name}`),
  });

  async function handleRequest(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = url.pathname;
    const method = req.method.toUpperCase();

    applySecurityHeaders(res);

    try {
      // Static frontend assets (served from public/ with traversal protection)
      if (serveStatic(req, res, pathname)) return;

      if ((method === 'GET' || method === 'HEAD') && pathname === '/healthz') {
        await db.query('SELECT 1');
        if (method === 'HEAD') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          return res.end();
        }
        return sendJson(res, 200, { ok: true, db: db.getMode() });
      }

      // Public, secret-free version contract (footer, admin System tab,
      // external monitoring). Never expose configuration here.
      if (method === 'GET' && pathname === '/api/version') {
        return sendJson(res, 200, await getVersionInfo(db));
      }

      const ctx = { req, res, url, pathname, method, store, auth, sse };

      // Public auth endpoints (session/setup/login/logout).
      if (await authRoutes.handlePublic(ctx)) return;

      // Remote MCP uses bearer tokens only (never cookies), with per-user scoping.
      if (pathname === '/mcp') {
        const session = await auth.authenticateRequest(req);
        if (!session || session.authType !== 'token') {
          return sendError(res, 401, ERROR_CODES.AUTH_REQUIRED, 'MCP erfordert ein Bearer-Token');
        }
        if (session.user.must_change_password) {
          return sendError(res, 403, ERROR_CODES.PASSWORD_CHANGE_REQUIRED, 'Bitte zuerst das Passwort ändern');
        }
        if (!mcpRateLimiter.check(session.user.id)) {
          return sendError(res, 429, ERROR_CODES.RATE_LIMITED, 'Zu viele MCP-Anfragen. Bitte später erneut versuchen.');
        }
        const rawToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
        if (await mcpRoutes.handle({ req, res, method, pathname, user: session.user, rawToken })) return;
      }

      if (!pathname.startsWith('/api/')) {
        return sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Nicht gefunden');
      }

      const session = await auth.authenticateRequest(req);
      if (!session) {
        return sendError(res, 401, ERROR_CODES.AUTH_REQUIRED, 'Nicht angemeldet');
      }

      ctx.session = session;
      ctx.userId = session.user.id;
      ctx.actor = `${session.user.username} (${session.authType === 'token' ? 'mcp' : 'web'})`;
      ctx.notify = () => notifyChange(req);

      // A temporary password must be changed before the rest of the API is usable.
      if (session.user.must_change_password) {
        const allowed = pathname === '/api/auth/password' ||
          pathname === '/api/auth/logout' ||
          pathname === '/api/auth/logout-all';
        if (!allowed) {
          return sendError(
            res,
            403,
            ERROR_CODES.PASSWORD_CHANGE_REQUIRED,
            'Bitte zuerst das Passwort ändern'
          );
        }
      }

      // Admin routes are cookie-only and checked against the admin role.
      if (await adminRoutes.handle(ctx)) return;

      // Protected API route modules (each returns true when it handled the request).
      if (await authRoutes.handleProtected(ctx)) return;
      if (await stateRoutes.handle(ctx)) return;
      if (await linkRoutes.handle(ctx)) return;
      if (await searchRoutes.handle(ctx)) return;
      if (await historyRoutes.handle(ctx)) return;
      if (await taskRoutes.handle(ctx)) return;
      if (await diaryRoutes.handle(ctx)) return;
      if (await tagRoutes.handle(ctx)) return;
      if (await projectRoutes.handle(ctx)) return;
      if (await attachmentRoutes.handle(ctx)) return;

      return sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Unbekannter Endpunkt');
    } catch (err) {
      const isHttpError = err instanceof HttpError;
      const status = isHttpError ? err.status : 500;
      const code = isHttpError ? err.code : ERROR_CODES.INTERNAL_ERROR;
      if (status >= 500) console.error('[API Fehler]', err);
      if (!res.headersSent) {
        const payload = isHttpError ? { error: err.message || code, code } : { error: 'Interner Serverfehler', code };
        if (isHttpError && err.details && typeof err.details === 'object') {
          Object.assign(payload, err.details);
        }
        sendJson(res, status, payload);
      }
    }
  }

  const server = http.createServer(handleRequest);

  return {
    server,
    store,
    sse,
    close: async () => {
      sse.close();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

module.exports = { createApp };
