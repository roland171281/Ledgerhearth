'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDatabase } = require('../../server/db');
const { createApp } = require('../../server/app');
const { createStore } = require('../../server/store');
const { createSystemStatus } = require('../../server/system-status');

/**
 * Starts a complete myTODOs test server.
 *
 * Technique:
 * - PGlite in memory (`memory://`) => no real files, no cleanup required.
 * - Real Node HTTP server on a random loopback port (0) => realistic HTTP contracts.
 * - `store` is returned as well so tests can seed data directly.
 */
async function startTestServer(options = {}) {
  // Let the test module finish registering its tests before initializing
  // PGlite. Starting inside the first test declaration can otherwise race
  // later declarations in the Electron Node runtime.
  await new Promise((resolve) => setImmediate(resolve));
  const db = createDatabase({ databaseUrl: '', pgliteDir: options.pgliteDir || 'memory://' });
  await db.initSchema();
  const backupDir = options.backupDir || fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-test-backups-'));
  const systemStatus = options.systemStatus || createSystemStatus({ backupDir });
  const app = createApp({
    db,
    sessionSecret: options.sessionSecret || 'test-secret-key-123',
    cookieSecure: 'false',
    trustProxy: options.trustProxy,
    loginRateLimit: options.loginRateLimit,
    updateChecker: options.updateChecker,
    systemStatus,
    upgradeClient: options.upgradeClient,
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
      if (!options.backupDir) fs.rmSync(backupDir, { recursive: true, force: true });
    },
  };
}

/**
 * Small HTTP client with a cookie jar (for session auth).
 *
 * - Stores the response `Set-Cookie` and sends it on subsequent requests.
 * - Sends JSON bodies automatically as `application/json`.
 * - Returns `{ status, data, headers }`; `data` is JSON or a Buffer (for binary responses).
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
 * Creates a user directly in the store and returns a logged-in cookie client.
 * Useful for tests that do not want to exercise the setup/login flow themselves.
 */
async function createLoggedInClient(srv, { username, password, displayName }) {
  await srv.store.createUser({ username, password, displayName: displayName || username });
  const client = createCookieClient(srv.baseUrl);
  const login = await client('POST', '/api/auth/login', { username, password });
  return { client, login };
}

module.exports = { startTestServer, createCookieClient, createLoggedInClient };
