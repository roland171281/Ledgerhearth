'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Health/Static: healthz, statische Assets und 404-Verhalten', async () => {
  // Basic infrastructure contracts: monitoring (healthz), serving the web app
  // and clean 404 responses for unknown paths.
  const srv = await startTestServer();
  try {
    // Healthcheck must be reachable without auth (for container/Traefik).
    const health = await fetch(srv.baseUrl + '/healthz');
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.equal(healthJson.ok, true);
    assert.ok(['pglite', 'pg', 'pg-mem'].includes(healthJson.db));

    // HEAD on healthz must also return 200 (common probe type).
    const headHealth = await fetch(srv.baseUrl + '/healthz', { method: 'HEAD' });
    assert.equal(headHealth.status, 200);

    // Static whitelisted files must be served.
    const index = await fetch(srv.baseUrl + '/');
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type') || '', /text\/html/);
    const html = await index.text();
    assert.match(html, /<html/i);

    // Security headers are applied to every response (static assets included).
    assert.equal(index.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(index.headers.get('x-frame-options'), 'DENY');
    assert.equal(index.headers.get('referrer-policy'), 'same-origin');

    const appJs = await fetch(srv.baseUrl + '/js/main.js');
    assert.equal(appJs.status, 200);
    assert.match(appJs.headers.get('content-type') || '', /javascript/);
    const apiJs = await fetch(srv.baseUrl + '/js/core/api.js');
    assert.equal(apiJs.status, 200);
    assert.match(apiJs.headers.get('content-type') || '', /javascript/);

    const css = await fetch(srv.baseUrl + '/styles/main.css');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type') || '', /text\/css/);

    // CSS partials are served too (the entry uses @import).
    const tokensCss = await fetch(srv.baseUrl + '/styles/tokens/base.css');
    assert.equal(tokensCss.status, 200);
    assert.match(tokensCss.headers.get('content-type') || '', /text\/css/);

    // ETag revalidation keeps the zero-build assets cache-friendly.
    const etag = css.headers.get('etag');
    assert.ok(etag, 'Static assets should expose an ETag');
    const notModified = await fetch(srv.baseUrl + '/styles/main.css', {
      headers: { 'If-None-Match': etag },
    });
    assert.equal(notModified.status, 304);

    // Encoded traversal must never reach files outside public/.
    const traversal = await fetch(srv.baseUrl + '/..%2fpackage.json');
    assert.equal(traversal.status, 404);

    // An unknown path must NOT be passed through as a static file.
    const nope = await fetch(srv.baseUrl + '/does-not-exist.txt');
    assert.equal(nope.status, 404);

    // Unknown API path without auth: protected area => 401 (no leak, no HTML).
    const nopeApi = await fetch(srv.baseUrl + '/api/nope');
    assert.equal(nopeApi.status, 401);
    const nopeJson = await nopeApi.json();
    assert.equal(nopeJson.code, 'AUTH_REQUIRED');
    assert.match(String(nopeJson.error), /Nicht angemeldet/);
  } finally {
    await srv.close();
  }
});

test('SSE: erfordert Auth und sendet data-changed Events (ohne Echo an eigenen Client)', async () => {
  // SSE is the live sync channel between tabs/clients. It must be protected and
  // broadcast changes, but not notify the triggering client twice.
  const srv = await startTestServer();
  try {
    // Without auth no event stream may be opened.
    const unauth = await fetch(srv.baseUrl + '/api/events');
    assert.equal(unauth.status, 401);

    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });

    // Extract the cookie from the logged-in client to use raw fetch with SSE.
    // To do so we log in a fresh client and read the Set-Cookie header.
    const loginRes = await fetch(srv.baseUrl + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'geheim' }),
    });
    const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie.includes('mytodos_session='));

    const ac = new AbortController();
    const sseRes = await fetch(srv.baseUrl + '/api/events?clientId=client-a', {
      headers: { Cookie: cookie },
      signal: ac.signal,
    });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);

    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    // Helper: reads until an event block with the desired name appears.
    async function readUntilEvent(eventName, timeoutMs = 2000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value, done } = await Promise.race([
          reader.read(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('SSE timeout')), Math.max(1, deadline - Date.now()))),
        ]);
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // SSE events are separated by a blank line.
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const part of parts) {
          if (part.includes(`event: ${eventName}`)) return part;
        }
      }
      throw new Error(`SSE Event "${eventName}" nicht empfangen`);
    }

    // The initial "connected" event must arrive.
    const connected = await readUntilEvent('connected');
    assert.match(connected, /client-a/);

    // A mutation by another client (client-b) must arrive at client-a as data-changed.
    const createRes = await fetch(srv.baseUrl + '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-client-id': 'client-b' },
      body: JSON.stringify({ title: 'SSE Test' }),
    });
    assert.equal(createRes.status, 201);

    const changed = await readUntilEvent('data-changed');
    const dataLine = changed.split('\n').find((line) => line.startsWith('data: '));
    assert.deepEqual(Object.keys(JSON.parse(dataLine.slice(6))), ['ts']);

    // A mutation from the same client (client-a) must NOT arrive as an echo.
    // We trigger a change and verify that no event arrives within a short time.
    const selfMutation = await fetch(srv.baseUrl + '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-client-id': 'client-a' },
      body: JSON.stringify({ title: 'Self' }),
    });
    assert.equal(selfMutation.status, 201);

    let gotUnexpected = false;
    try {
      await readUntilEvent('data-changed', 400);
      gotUnexpected = true;
    } catch (e) {
      // Expected: timeout, no echo.
      assert.match(String(e.message), /timeout/i);
    }
    assert.equal(gotUnexpected, false, 'Eigener Client darf kein Echo-Event erhalten');

    ac.abort();
  } finally {
    await srv.close();
  }
});
