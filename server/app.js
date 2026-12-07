'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { createStore } = require('./store');
const { createAuthManager } = require('./auth');
const { createSseHub } = require('./sse');
const { createRateLimiter } = require('./auth/rate-limit');
const { ERROR_CODES, HttpError } = require('./errors');
const { sendJson, sendError, applySecurityHeaders } = require('./http');
const { createAuthRoutes } = require('./routes/auth-routes');
const { createStateRoutes } = require('./routes/state-routes');
const { createTaskRoutes } = require('./routes/task-routes');
const { createHistoryRoutes } = require('./routes/history-routes');
const { createDiaryRoutes } = require('./routes/diary-routes');
const { createTagRoutes } = require('./routes/tag-routes');
const { createAttachmentRoutes } = require('./routes/attachment-routes');

const ROOT_DIR = path.resolve(__dirname, '..');
const STATIC_FILES = {
  '/': { file: 'index.html', mime: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', mime: 'text/html; charset=utf-8' },
  '/app.js': { file: 'app.js', mime: 'application/javascript; charset=utf-8' },
  '/web-api.js': { file: 'web-api.js', mime: 'application/javascript; charset=utf-8' },
  '/style.css': { file: 'style.css', mime: 'text/css; charset=utf-8' },
};

function createApp({ db, sessionSecret, cookieSecure, trustProxy, loginRateLimit } = {}) {
  const store = createStore(db);
  const auth = createAuthManager(store, { sessionSecret, cookieSecure, trustProxy });
  const sse = createSseHub();
  const authRateLimiter = createRateLimiter(loginRateLimit || { windowMs: 60_000, max: 10 });

  function clientKey(req) {
    if (trustProxy !== false) {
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

  function notifyChange(req, userId, reason = 'update') {
    const clientId = String(req.headers['x-client-id'] || '');
    sse.broadcast(userId, 'data-changed', { reason, ts: Date.now() }, clientId);
  }

  const authRoutes = createAuthRoutes({ store, auth, enforceAuthRateLimit });
  const stateRoutes = createStateRoutes({ store, sse });
  const taskRoutes = createTaskRoutes({ store });
  const historyRoutes = createHistoryRoutes({ store });
  const diaryRoutes = createDiaryRoutes({ store });
  const tagRoutes = createTagRoutes({ store });
  const attachmentRoutes = createAttachmentRoutes({ store });

  async function handleRequest(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = url.pathname;
    const method = req.method.toUpperCase();

    applySecurityHeaders(res);

    try {
      // Static frontend assets (whitelist only)
      if ((method === 'GET' || method === 'HEAD') && STATIC_FILES[pathname]) {
        const asset = STATIC_FILES[pathname];
        const filePath = path.join(ROOT_DIR, asset.file);
        const content = fs.readFileSync(filePath);
        res.writeHead(200, {
          'Content-Type': asset.mime,
          'Content-Length': content.length,
          'Cache-Control': 'no-cache',
        });
        res.end(method === 'HEAD' ? undefined : content);
        return;
      }

      if ((method === 'GET' || method === 'HEAD') && pathname === '/healthz') {
        await db.query('SELECT 1');
        if (method === 'HEAD') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          return res.end();
        }
        return sendJson(res, 200, { ok: true, db: db.getMode() });
      }

      const ctx = { req, res, url, pathname, method, store, auth, sse };

      // Public auth endpoints (session/setup/login/logout).
      if (await authRoutes.handlePublic(ctx)) return;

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
      ctx.notify = (reason) => notifyChange(req, session.user.id, reason);

      // Protected API route modules (each returns true when it handled the request).
      if (await authRoutes.handleProtected(ctx)) return;
      if (await stateRoutes.handle(ctx)) return;
      if (await historyRoutes.handle(ctx)) return;
      if (await taskRoutes.handle(ctx)) return;
      if (await diaryRoutes.handle(ctx)) return;
      if (await tagRoutes.handle(ctx)) return;
      if (await attachmentRoutes.handle(ctx)) return;

      return sendError(res, 404, ERROR_CODES.NOT_FOUND, 'Unbekannter Endpunkt');
    } catch (err) {
      const isHttpError = err instanceof HttpError;
      const status = isHttpError
        ? err.status
        : (err.status || (err.message && /ungültig|leer|falsch|existiert|unbekannt|mindestens|mind\.|invalid|empty|wrong|exists|unknown|at least/i.test(err.message) ? 400 : 500));
      const code = isHttpError
        ? err.code
        : (status >= 500 ? ERROR_CODES.INTERNAL_ERROR : ERROR_CODES.VALIDATION_ERROR);
      if (status >= 500) console.error('[API Fehler]', err);
      if (!res.headersSent) {
        sendError(res, status, code, err.message || 'Interner Serverfehler');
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
