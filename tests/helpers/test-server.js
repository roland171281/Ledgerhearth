'use strict';

const { createDatabase } = require('../../server/db');
const { createApp } = require('../../server/app');
const { createStore } = require('../../server/store');

/**
 * Startet einen vollständigen myTODOs-Testserver.
 *
 * Technik:
 * - PGlite im Speicher (`memory://`) => keine echten Dateien, kein Aufräumen nötig.
 * - Echter Node-HTTP-Server auf zufälligem Loopback-Port (0) => realistische HTTP-Verträge.
 * - `store` wird zusätzlich zurückgegeben, damit Tests gezielt Seed-Daten anlegen können.
 */
async function startTestServer(options = {}) {
  const db = createDatabase({ databaseUrl: '', pgliteDir: options.pgliteDir || 'memory://' });
  await db.initSchema();
  const app = createApp({
    db,
    sessionSecret: options.sessionSecret || 'test-secret-key-123',
    cookieSecure: 'false',
    loginRateLimit: options.loginRateLimit,
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const store = createStore(db);
  return {
    baseUrl,
    db,
    app,
    store,
    close: async () => {
      await app.close();
      await db.close();
    },
  };
}

/**
 * Kleiner HTTP-Client mit Cookie-Jar (für Session-Auth).
 *
 * - Speichert das `Set-Cookie` der Antwort und sendet es bei Folge-Requests.
 * - Sendet JSON-Bodies automatisch als `application/json`.
 * - Gibt `{ status, data, headers }` zurück; `data` ist JSON or a Buffer (for binary responses).
 */
function createCookieClient(baseUrl) {
  let cookie = '';
  return async function req(method, urlPath, body, extraHeaders = {}) {
    const headers = { ...extraHeaders };
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(baseUrl + urlPath, { method, headers, body: payload });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      cookie = setCookie.split(';')[0];
    }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers, ok: res.ok };
  };
}

/**
 * Legt einen Benutzer direkt im Store an und liefert einen eingeloggten Cookie-Client zurück.
 * Praktisch für Tests, die nicht den Setup-/Login-Flow selbst prüfen wollen.
 */
async function createLoggedInClient(srv, { username, password, displayName }) {
  await srv.store.createUser({ username, password, displayName: displayName || username });
  const client = createCookieClient(srv.baseUrl);
  const login = await client('POST', '/api/auth/login', { username, password });
  return { client, login };
}

module.exports = { startTestServer, createCookieClient, createLoggedInClient };
