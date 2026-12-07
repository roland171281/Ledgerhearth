'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { createStore } = require('./store');
const { createAuthManager } = require('./auth');
const { createSseHub } = require('./sse');

const ROOT_DIR = path.resolve(__dirname, '..');
const STATIC_FILES = {
  '/': { file: 'index.html', mime: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', mime: 'text/html; charset=utf-8' },
  '/app.js': { file: 'app.js', mime: 'application/javascript; charset=utf-8' },
  '/web-api.js': { file: 'web-api.js', mime: 'application/javascript; charset=utf-8' },
  '/style.css': { file: 'style.css', mime: 'text/css; charset=utf-8' },
};

const ALLOWED_IMAGE_MIMES = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/gif', '.gif'],
  ['image/webp', '.webp'],
  ['image/svg+xml', '.svg'],
]);

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function createApp({ db, sessionSecret, cookieSecure, trustProxy } = {}) {
  const store = createStore(db);
  const auth = createAuthManager(store, { sessionSecret, cookieSecure, trustProxy });
  const sse = createSseHub();

  function notifyChange(req, userId, reason = 'update') {
    const clientId = String(req.headers['x-client-id'] || '');
    sse.broadcast(userId, 'data-changed', { reason, ts: Date.now() }, clientId);
  }

  async function handleRequest(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = url.pathname;
    const method = req.method.toUpperCase();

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

      /* ---------- Public Auth Routes ---------- */
      if (method === 'GET' && pathname === '/api/auth/session') {
        const session = await auth.authenticateRequest(req);
        if (session) {
          return sendJson(res, 200, { authenticated: true, user: session.user, needsSetup: false });
        }
        const totalUsers = await store.countUsers();
        return sendJson(res, 200, { authenticated: false, needsSetup: totalUsers === 0 });
      }

      if (method === 'POST' && pathname === '/api/auth/setup') {
        const totalUsers = await store.countUsers();
        if (totalUsers > 0) {
          return sendJson(res, 403, { error: 'Ersteinrichtung bereits abgeschlossen' });
        }
        const body = await readJsonBody(req);
        const user = await store.createUser({
          username: body.username,
          displayName: body.displayName || body.username,
          password: body.password,
        });
        const cookie = auth.formatSessionCookie(req, user.id);
        return sendJson(res, 201, { user }, { 'Set-Cookie': cookie });
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const user = await store.verifyUserCredentials(body.username, body.password);
        if (!user) {
          return sendJson(res, 401, { error: 'Benutzername oder Passwort falsch' });
        }
        const cookie = auth.formatSessionCookie(req, user.id);
        return sendJson(res, 200, { user }, { 'Set-Cookie': cookie });
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': auth.formatClearSessionCookie(req) });
      }

      /* ---------- Protected API Routes ---------- */
      if (!pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'Nicht gefunden' });
      }

      const session = await auth.authenticateRequest(req);
      if (!session) {
        return sendJson(res, 401, { error: 'Nicht angemeldet' });
      }
      const userId = session.user.id;
      const actor = `${session.user.username} (${session.authType === 'token' ? 'mcp' : 'web'})`;

      // Account & Tokens
      if (method === 'POST' && pathname === '/api/auth/password') {
        const body = await readJsonBody(req);
        await store.changeUserPassword(userId, body.oldPassword, body.newPassword);
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'GET' && pathname === '/api/auth/tokens') {
        const tokens = await store.listApiTokens(userId);
        return sendJson(res, 200, { tokens });
      }

      if (method === 'POST' && pathname === '/api/auth/tokens') {
        const body = await readJsonBody(req);
        const created = await store.createApiToken(userId, body.label || 'MCP');
        return sendJson(res, 201, created);
      }

      let m;
      if (method === 'DELETE' && (m = pathname.match(/^\/api\/auth\/tokens\/([^/]+)$/))) {
        const ok = await store.deleteApiToken(userId, decodeURIComponent(m[1]));
        return ok ? sendJson(res, 200, { ok: true }) : sendJson(res, 404, { error: 'Token nicht gefunden' });
      }

      // SSE
      if (method === 'GET' && pathname === '/api/events') {
        const clientId = String(url.searchParams.get('clientId') || '');
        sse.subscribe(req, res, userId, clientId);
        return;
      }

      // State
      if (method === 'GET' && pathname === '/api/state') {
        const state = await store.getState(userId);
        return sendJson(res, 200, state);
      }

      // Trash (deleted tasks)
      if (method === 'GET' && pathname === '/api/trash') {
        const deleted = await store.listDeletedTasks(userId);
        return sendJson(res, 200, { deleted });
      }

      // Tasks
      if (method === 'POST' && pathname === '/api/tasks') {
        const body = await readJsonBody(req);
        const task = await store.createTask(userId, body, actor);
        notifyChange(req, userId, 'task:create');
        return sendJson(res, 201, task);
      }

      if (method === 'GET' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/history$/))) {
        const history = await store.getTaskHistory(userId, decodeURIComponent(m[1]));
        return sendJson(res, 200, { history });
      }

      if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/restore$/))) {
        const body = await readJsonBody(req);
        const task = await store.restoreTaskRevision(userId, decodeURIComponent(m[1]), body.rev, actor);
        if (!task) return sendJson(res, 404, { error: 'Revision nicht gefunden' });
        notifyChange(req, userId, 'task:restore');
        return sendJson(res, 200, task);
      }

      if (method === 'GET' && (m = pathname.match(/^\/api\/tasks\/([^/]+)$/))) {
        const task = await store.getTaskById(userId, decodeURIComponent(m[1]));
        return task ? sendJson(res, 200, task) : sendJson(res, 404, { error: 'Aufgabe nicht gefunden' });
      }

      if (method === 'PATCH' && (m = pathname.match(/^\/api\/tasks\/([^/]+)$/))) {
        const body = await readJsonBody(req);
        const task = await store.updateTask(userId, decodeURIComponent(m[1]), body, actor);
        if (!task) return sendJson(res, 404, { error: 'Aufgabe nicht gefunden' });
        notifyChange(req, userId, 'task:update');
        return sendJson(res, 200, task);
      }

      if (method === 'DELETE' && (m = pathname.match(/^\/api\/tasks\/([^/]+)$/))) {
        const ok = await store.deleteTask(userId, decodeURIComponent(m[1]), actor);
        if (!ok) return sendJson(res, 404, { error: 'Aufgabe nicht gefunden' });
        notifyChange(req, userId, 'task:delete');
        return sendJson(res, 200, { ok: true });
      }

      // Subtasks
      if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/subtasks$/))) {
        const body = await readJsonBody(req);
        const sub = await store.addSubtask(userId, decodeURIComponent(m[1]), body, actor);
        if (!sub) return sendJson(res, 404, { error: 'Aufgabe nicht gefunden' });
        notifyChange(req, userId, 'subtask:create');
        return sendJson(res, 201, sub);
      }

      if (method === 'PUT' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/subtasks\/reorder$/))) {
        const body = await readJsonBody(req);
        const ok = await store.reorderSubtasks(userId, decodeURIComponent(m[1]), Array.isArray(body.ids) ? body.ids : [], actor);
        if (!ok) return sendJson(res, 404, { error: 'Aufgabe nicht gefunden' });
        notifyChange(req, userId, 'subtask:reorder');
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'PATCH' && (m = pathname.match(/^\/api\/subtasks\/([^/]+)$/))) {
        const body = await readJsonBody(req);
        const sub = await store.updateSubtask(userId, decodeURIComponent(m[1]), body, actor);
        if (!sub) return sendJson(res, 404, { error: 'Unteraufgabe nicht gefunden' });
        notifyChange(req, userId, 'subtask:update');
        return sendJson(res, 200, sub);
      }

      if (method === 'DELETE' && (m = pathname.match(/^\/api\/subtasks\/([^/]+)$/))) {
        const ok = await store.deleteSubtask(userId, decodeURIComponent(m[1]), actor);
        if (!ok) return sendJson(res, 404, { error: 'Unteraufgabe nicht gefunden' });
        notifyChange(req, userId, 'subtask:delete');
        return sendJson(res, 200, { ok: true });
      }

      // Comments
      if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/comments$/))) {
        const body = await readJsonBody(req);
        const comment = await store.addComment(userId, decodeURIComponent(m[1]), body);
        if (!comment) return sendJson(res, 404, { error: 'Aufgabe nicht gefunden' });
        notifyChange(req, userId, 'comment:create');
        return sendJson(res, 201, comment);
      }

      if (method === 'DELETE' && (m = pathname.match(/^\/api\/comments\/([^/]+)$/))) {
        const ok = await store.deleteComment(userId, decodeURIComponent(m[1]));
        if (!ok) return sendJson(res, 404, { error: 'Kommentar nicht gefunden' });
        notifyChange(req, userId, 'comment:delete');
        return sendJson(res, 200, { ok: true });
      }

      // Work Logs
      if (method === 'PUT' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/work\/([^/]+)$/))) {
        const body = await readJsonBody(req);
        const resLog = await store.setWorkLog(userId, decodeURIComponent(m[1]), decodeURIComponent(m[2]), body.hours || 0, actor);
        if (!resLog) return sendJson(res, 404, { error: 'Aufgabe nicht gefunden' });
        notifyChange(req, userId, 'work:set');
        return sendJson(res, 200, resLog);
      }

      if (method === 'DELETE' && (m = pathname.match(/^\/api\/tasks\/([^/]+)\/work\/([^/]+)$/))) {
        const ok = await store.deleteWorkLog(userId, decodeURIComponent(m[1]), decodeURIComponent(m[2]), actor);
        notifyChange(req, userId, 'work:delete');
        return sendJson(res, 200, { ok });
      }

      // Days & Extras
      if (method === 'PUT' && (m = pathname.match(/^\/api\/days\/([^/]+)\/notes$/))) {
        const body = await readJsonBody(req);
        const resDay = await store.setDayNotes(userId, decodeURIComponent(m[1]), body.notes || '');
        notifyChange(req, userId, 'day:notes');
        return sendJson(res, 200, resDay);
      }

      if (method === 'POST' && (m = pathname.match(/^\/api\/days\/([^/]+)\/extras$/))) {
        const body = await readJsonBody(req);
        const extra = await store.addExtra(userId, decodeURIComponent(m[1]), body);
        notifyChange(req, userId, 'extra:create');
        return sendJson(res, 201, extra);
      }

      if (method === 'PATCH' && (m = pathname.match(/^\/api\/extras\/([^/]+)$/))) {
        const body = await readJsonBody(req);
        const extra = await store.updateExtra(userId, decodeURIComponent(m[1]), body);
        if (!extra) return sendJson(res, 404, { error: 'Eintrag nicht gefunden' });
        notifyChange(req, userId, 'extra:update');
        return sendJson(res, 200, extra);
      }

      if (method === 'DELETE' && (m = pathname.match(/^\/api\/extras\/([^/]+)$/))) {
        const ok = await store.deleteExtra(userId, decodeURIComponent(m[1]));
        if (!ok) return sendJson(res, 404, { error: 'Eintrag nicht gefunden' });
        notifyChange(req, userId, 'extra:delete');
        return sendJson(res, 200, { ok: true });
      }

      // Tags
      if (method === 'POST' && pathname === '/api/tags') {
        const body = await readJsonBody(req);
        const name = await store.createTag(userId, body.name);
        notifyChange(req, userId, 'tag:create');
        return sendJson(res, 201, { name });
      }

      if (method === 'PATCH' && (m = pathname.match(/^\/api\/tags\/([^/]+)$/))) {
        const body = await readJsonBody(req);
        const ok = await store.renameOrMergeTag(userId, decodeURIComponent(m[1]), body.name);
        if (!ok) return sendJson(res, 404, { error: 'Tag nicht gefunden' });
        notifyChange(req, userId, 'tag:rename');
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'DELETE' && (m = pathname.match(/^\/api\/tags\/([^/]+)$/))) {
        const ok = await store.deleteTag(userId, decodeURIComponent(m[1]));
        if (!ok) return sendJson(res, 404, { error: 'Tag nicht gefunden' });
        notifyChange(req, userId, 'tag:delete');
        return sendJson(res, 200, { ok: true });
      }

      // Attachments (bis 15 MB JSON -> ~10 MB Bild)
      if (method === 'POST' && pathname === '/api/attachments') {
        const body = await readJsonBody(req, 15 * 1024 * 1024);
        const mime = String(body.mime || '').toLowerCase();
        const ext = ALLOWED_IMAGE_MIMES.get(mime);
        if (!ext) {
          return sendJson(res, 400, { error: 'Unsupported image type: ' + mime });
        }
        const b64 = String(body.base64 || '');
        if (!b64) return sendJson(res, 400, { error: 'Leere Bilddaten' });
        const buffer = Buffer.from(b64, 'base64');
        const filename = body.filename || `img-${Date.now()}${ext}`;
        const saved = await store.saveAttachment(userId, { filename, mime, buffer });
        return sendJson(res, 201, saved);
      }

      if (method === 'GET' && (m = pathname.match(/^\/api\/attachments\/([^/]+)$/))) {
        const att = await store.getAttachment(userId, decodeURIComponent(m[1]));
        if (!att) return sendJson(res, 404, { error: 'Anhang nicht gefunden' });
        res.writeHead(200, {
          'Content-Type': att.mime,
          'Content-Length': att.data.length,
          'Cache-Control': 'private, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        });
        res.end(att.data);
        return;
      }

      return sendJson(res, 404, { error: 'Unbekannter Endpunkt' });
    } catch (err) {
      const status = err.status || (err.message && /ungültig|leer|falsch|existiert|unbekannt|mindestens|mind\.|invalid|empty|wrong|exists|unknown|at least/i.test(err.message) ? 400 : 500);
      if (status >= 500) console.error('[API Fehler]', err);
      if (!res.headersSent) {
        sendJson(res, status, { error: err.message || 'Interner Serverfehler' });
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
