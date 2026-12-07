'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Health/Static: healthz, statische Assets und 404-Verhalten', async () => {
  // Basale Infrastruktur-Contracts: Monitoring (healthz), Auslieferung der Web-App
  // und saubere 404-Antworten für unbekannte Pfade.
  const srv = await startTestServer();
  try {
    // Healthcheck muss ohne Auth erreichbar sein (für Container/Traefik).
    const health = await fetch(srv.baseUrl + '/healthz');
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.equal(healthJson.ok, true);
    assert.ok(['pglite', 'pg', 'pg-mem'].includes(healthJson.db));

    // HEAD auf healthz soll ebenfalls 200 liefern (häufiger Probe-Typ).
    const headHealth = await fetch(srv.baseUrl + '/healthz', { method: 'HEAD' });
    assert.equal(headHealth.status, 200);

    // Statische Whitelist-Dateien müssen ausgeliefert werden.
    const index = await fetch(srv.baseUrl + '/');
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type') || '', /text\/html/);
    const html = await index.text();
    assert.match(html, /<html/i);

    const appJs = await fetch(srv.baseUrl + '/app.js');
    assert.equal(appJs.status, 200);
    assert.match(appJs.headers.get('content-type') || '', /javascript/);

    const css = await fetch(srv.baseUrl + '/style.css');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type') || '', /text\/css/);

    // Unbekannter Pfad darf NICHT als statische Datei durchgereicht werden.
    const nope = await fetch(srv.baseUrl + '/does-not-exist.txt');
    assert.equal(nope.status, 404);

    // Unbekannter API-Pfad ohne Auth: geschützter Bereich => 401 (kein Leak, kein HTML).
    const nopeApi = await fetch(srv.baseUrl + '/api/nope');
    assert.equal(nopeApi.status, 401);
    const nopeJson = await nopeApi.json();
    assert.match(String(nopeJson.error), /Nicht angemeldet/);
  } finally {
    await srv.close();
  }
});

test('SSE: erfordert Auth und sendet data-changed Events (ohne Echo an eigenen Client)', async () => {
  // SSE ist der Live-Sync-Kanal zwischen Tabs/Clients. Er muss geschützt sein und
  // Änderungen broadcasten, aber den auslösenden Client nicht doppelt benachrichtigen.
  const srv = await startTestServer();
  try {
    // Ohne Auth darf kein Event-Stream geöffnet werden.
    const unauth = await fetch(srv.baseUrl + '/api/events');
    assert.equal(unauth.status, 401);

    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });

    // Cookie aus dem eingeloggten Client extrahieren, um raw fetch mit SSE zu nutzen.
    // Wir loggen dazu einen frischen Client ein und lesen den Set-Cookie-Header.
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

    // Hilfsfunktion: liest bis ein Event-Block mit dem gewünschten Namen auftaucht.
    async function readUntilEvent(eventName, timeoutMs = 2000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value, done } = await Promise.race([
          reader.read(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('SSE timeout')), Math.max(1, deadline - Date.now()))),
        ]);
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // SSE-Events sind durch Leerzeile getrennt.
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const part of parts) {
          if (part.includes(`event: ${eventName}`)) return part;
        }
      }
      throw new Error(`SSE Event "${eventName}" nicht empfangen`);
    }

    // Initiales "connected"-Event muss kommen.
    const connected = await readUntilEvent('connected');
    assert.match(connected, /client-a/);

    // Mutation durch anderen Client (client-b) soll bei client-a als data-changed ankommen.
    const createRes = await fetch(srv.baseUrl + '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-client-id': 'client-b' },
      body: JSON.stringify({ title: 'SSE Test' }),
    });
    assert.equal(createRes.status, 201);

    const changed = await readUntilEvent('data-changed');
    assert.match(changed, /task:create/);

    // Mutation vom selben Client (client-a) darf NICHT als Echo ankommen.
    // Wir triggern eine Änderung und prüfen, dass innerhalb kurzer Zeit kein Event kommt.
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
      // Erwartet: Timeout, kein Echo.
      assert.match(String(e.message), /timeout/i);
    }
    assert.equal(gotUnexpected, false, 'Eigener Client darf kein Echo-Event erhalten');

    ac.abort();
  } finally {
    await srv.close();
  }
});
