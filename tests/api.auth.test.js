'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Auth: Erst-Setup, Session, Login, Logout, Passwort ändern, Fehlerfälle', async () => {
  // Dieser Test deckt den kompletten Auth-Lebenszyklus ab, weil fast alle geschützten
  // Funktionen davon abhängen, dass Session/Auth korrekt und sicher funktioniert.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);

    // Frische Instanz: noch kein User => Setup ist nötig.
    const s0 = await alice('GET', '/api/auth/session');
    assert.equal(s0.status, 200);
    assert.deepEqual(s0.data, { authenticated: false, needsSetup: true });

    // Ungültiger Setup-Request (zu kurzes Passwort) muss sauber 400 liefern.
    const badSetup = await alice('POST', '/api/auth/setup', { username: 'alice', password: '123' });
    assert.equal(badSetup.status, 400);
    assert.match(String(badSetup.data.error), /mindestens 4 Zeichen/);

    // Gültige Ersteinrichtung legt User an und liefert direkt eine Session.
    const setup = await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim', displayName: 'Alice' });
    assert.equal(setup.status, 201);
    assert.equal(setup.data.user.username, 'alice');

    // Session-Endpoint muss den eingeloggten User melden.
    const s1 = await alice('GET', '/api/auth/session');
    assert.equal(s1.status, 200);
    assert.equal(s1.data.authenticated, true);
    assert.equal(s1.data.user.username, 'alice');

    // Zweiter Setup-Versuch ist gesperrt (verhindert Übernahme einer laufenden Instanz).
    const setup2 = await alice('POST', '/api/auth/setup', { username: 'eve', password: 'geheim' });
    assert.equal(setup2.status, 403);

    // Login mit falschem Passwort darf keine Session liefern.
    const bob = createCookieClient(srv.baseUrl);
    const badLogin = await bob('POST', '/api/auth/login', { username: 'alice', password: 'falsch' });
    assert.equal(badLogin.status, 401);

    // Login mit korrektem Passwort funktioniert.
    const okLogin = await bob('POST', '/api/auth/login', { username: 'alice', password: 'geheim' });
    assert.equal(okLogin.status, 200);
    assert.equal(okLogin.data.user.username, 'alice');

    // Passwort ändern: falsches altes Passwort wird abgelehnt.
    const badPw = await alice('POST', '/api/auth/password', { oldPassword: 'nope', newPassword: 'neu1234' });
    assert.equal(badPw.status, 400);

    // Passwort ändern: korrektes altes Passwort akzeptiert.
    const pwOk = await alice('POST', '/api/auth/password', { oldPassword: 'geheim', newPassword: 'neu1234' });
    assert.equal(pwOk.status, 200);

    // Altes Passwort ist danach ungültig, neues gültig.
    const oldPwLogin = await createCookieClient(srv.baseUrl)('POST', '/api/auth/login', { username: 'alice', password: 'geheim' });
    assert.equal(oldPwLogin.status, 401);
    const newPwLogin = await createCookieClient(srv.baseUrl)('POST', '/api/auth/login', { username: 'alice', password: 'neu1234' });
    assert.equal(newPwLogin.status, 200);

    // Logout löscht die Session: geschützte Endpunkte müssen danach 401 liefern.
    const logout = await alice('POST', '/api/auth/logout');
    assert.equal(logout.status, 200);
    const afterLogout = await alice('GET', '/api/state');
    assert.equal(afterLogout.status, 401);
  } finally {
    await srv.close();
  }
});

test('Auth: API-Token (Bearer) für MCP, Listing/Revocation, ungültiger Token', async () => {
  // Tokens sind der MCP-Zugangsweg; sie müssen isoliert funktionieren und sauber widerrufbar sein.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });

    // Token anlegen: Rohwert wird nur einmal zurückgegeben.
    const created = await alice('POST', '/api/auth/tokens', { label: 'MCP-Test' });
    assert.equal(created.status, 201);
    assert.match(created.data.token, /^mtd_/);
    assert.equal(created.data.label, 'MCP-Test');

    // Listing zeigt Metadaten, aber nie den Roh-Token.
    const listed = await alice('GET', '/api/auth/tokens');
    assert.equal(listed.status, 200);
    assert.equal(listed.data.tokens.length, 1);
    assert.equal(listed.data.tokens[0].label, 'MCP-Test');
    assert.equal('token' in listed.data.tokens[0], false);

    // Bearer-Token darf auf geschützte API zugreifen (MCP-Fall).
    const bearerRes = await fetch(srv.baseUrl + '/api/state', {
      headers: { Authorization: `Bearer ${created.data.token}` },
    });
    assert.equal(bearerRes.status, 200);
    const state = await bearerRes.json();
    assert.ok(Array.isArray(state.tasks));

    // Ungültiger Bearer muss 401 liefern.
    const bad = await fetch(srv.baseUrl + '/api/state', {
      headers: { Authorization: 'Bearer mtd_definitiv_falsch' },
    });
    assert.equal(bad.status, 401);

    // Löschen des Tokens entzieht sofort den Zugriff.
    const tokenId = listed.data.tokens[0].id;
    const del = await alice('DELETE', `/api/auth/tokens/${tokenId}`);
    assert.equal(del.status, 200);

    const afterRevoke = await fetch(srv.baseUrl + '/api/state', {
      headers: { Authorization: `Bearer ${created.data.token}` },
    });
    assert.equal(afterRevoke.status, 401);

    // Unbekannte Token-ID => 404.
    const delMissing = await alice('DELETE', '/api/auth/tokens/tok_gibt_es_nicht');
    assert.equal(delMissing.status, 404);
  } finally {
    await srv.close();
  }
});

test('Auth: Bearer-Token wird als Actor "(mcp)" in der Task-History protokolliert', async () => {
  // Wichtig für Nachvollziehbarkeit: Änderungen über MCP sollen im Verlauf klar markiert sein.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
    const tokenRes = await alice('POST', '/api/auth/tokens', { label: 'MCP' });
    assert.equal(tokenRes.status, 201);

    // Task über Bearer-Token (wie MCP-Server) anlegen.
    const createRes = await fetch(srv.baseUrl + '/api/tasks', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenRes.data.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Via MCP', list: 'backlog' }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();

    // History muss den Actor "alice (mcp)" tragen.
    const hist = await alice('GET', `/api/tasks/${created.id}/history`);
    assert.equal(hist.status, 200);
    assert.equal(hist.data.history[0].actor, 'alice (mcp)');
  } finally {
    await srv.close();
  }
});
