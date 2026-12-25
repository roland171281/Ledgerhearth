'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Auth matrix: unauthenticated REST denial has stable shape and no task side effect', async () => {
  const srv = await startTestServer();
  try {
    const response = await fetch(srv.baseUrl + '/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Denied task' }),
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).code, 'AUTH_REQUIRED');
    const tasks = await srv.db.query('SELECT COUNT(*)::int AS count FROM tasks');
    assert.equal(Number(tasks.rows[0].count), 0);
  } finally {
    await srv.close();
  }
});

test('Auth: initial setup, session, login, logout, password change, error cases', async () => {
  // This test covers the full auth lifecycle because almost all protected
  // features depend on session/auth working correctly and securely.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);

    // Fresh instance: no user yet => setup is required.
    const s0 = await alice('GET', '/api/auth/session');
    assert.equal(s0.status, 200);
    assert.deepEqual(s0.data, { authenticated: false, needsSetup: true });

    // Invalid setup request (password too short) must return a clean 400.
    const badSetup = await alice('POST', '/api/auth/setup', { username: 'alice', password: '123' });
    assert.equal(badSetup.status, 400);
    assert.equal(badSetup.data.code, 'VALIDATION_ERROR');
    assert.match(String(badSetup.data.error), /mindestens 4 Zeichen/);

    // Valid initial setup creates the user and returns a session immediately.
    const setup = await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim', displayName: 'Alice' });
    assert.equal(setup.status, 201);
    assert.equal(setup.data.user.username, 'alice');
    assert.equal(setup.data.user.role, 'admin');

    // The session endpoint must report the logged-in user.
    const s1 = await alice('GET', '/api/auth/session');
    assert.equal(s1.status, 200);
    assert.equal(s1.data.authenticated, true);
    assert.equal(s1.data.user.username, 'alice');

    // Second setup attempt is blocked (prevents takeover of a running instance).
    const setup2 = await alice('POST', '/api/auth/setup', { username: 'eve', password: 'geheim' });
    assert.equal(setup2.status, 403);
    assert.equal(setup2.data.code, 'SETUP_ALREADY_DONE');

    // Login with a wrong password must not return a session.
    const bob = createCookieClient(srv.baseUrl);
    const badLogin = await bob('POST', '/api/auth/login', { username: 'alice', password: 'falsch' });
    assert.equal(badLogin.status, 401);
    assert.equal(badLogin.data.code, 'INVALID_CREDENTIALS');

    // Per-user preferences (locale/theme/accent) are validated and persisted.
    const prefs = await alice('PATCH', '/api/auth/preferences', {
      locale: 'en',
      theme: 'dark',
      accent: '#ff8800',
    });
    assert.equal(prefs.status, 200);
    assert.equal(prefs.data.user.locale, 'en');
    assert.equal(prefs.data.user.theme, 'dark');
    assert.equal(prefs.data.user.accent, '#ff8800');
    const prefsSession = await alice('GET', '/api/auth/session');
    assert.equal(prefsSession.data.user.locale, 'en');
    const themed = await alice('PATCH', '/api/auth/preferences', { theme: 'nord' });
    assert.equal(themed.status, 200);
    assert.equal(themed.data.user.theme, 'nord');
    const ocean = await alice('PATCH', '/api/auth/preferences', { theme: 'ozean' });
    assert.equal(ocean.status, 200);
    assert.equal(ocean.data.user.theme, 'ozean');
    const badTheme = await alice('PATCH', '/api/auth/preferences', { theme: 'neon' });
    assert.equal(badTheme.status, 400);
    assert.equal(badTheme.data.code, 'VALIDATION_ERROR');
    const sized = await alice('PATCH', '/api/auth/preferences', { font_size: 'large' });
    assert.equal(sized.status, 200);
    assert.equal(sized.data.user.font_size, 'large');
    const badSize = await alice('PATCH', '/api/auth/preferences', { font_size: 'huge' });
    assert.equal(badSize.status, 400);
    assert.equal(badSize.data.code, 'VALIDATION_ERROR');
    const badPrefs = await alice('PATCH', '/api/auth/preferences', { locale: 'xx' });
    assert.equal(badPrefs.status, 400);
    assert.equal(badPrefs.data.code, 'VALIDATION_ERROR');

    // Login with the correct password works.
    const okLogin = await bob('POST', '/api/auth/login', { username: 'alice', password: 'geheim' });
    assert.equal(okLogin.status, 200);
    assert.equal(okLogin.data.user.username, 'alice');
    assert.equal(okLogin.data.user.locale, 'en');

    // Change password: wrong old password is rejected.
    const badPw = await alice('POST', '/api/auth/password', { oldPassword: 'nope', newPassword: 'neu1234' });
    assert.equal(badPw.status, 400);
    assert.equal(badPw.data.code, 'INVALID_CREDENTIALS');

    // Change password: correct old password is accepted.
    const pwOk = await alice('POST', '/api/auth/password', { oldPassword: 'geheim', newPassword: 'neu1234' });
    assert.equal(pwOk.status, 200);

    // Old password is invalid afterwards, new one is valid.
    const oldPwLogin = await createCookieClient(srv.baseUrl)('POST', '/api/auth/login', { username: 'alice', password: 'geheim' });
    assert.equal(oldPwLogin.status, 401);
    const newPwLogin = await createCookieClient(srv.baseUrl)('POST', '/api/auth/login', { username: 'alice', password: 'neu1234' });
    assert.equal(newPwLogin.status, 200);

    // Logout deletes the session: protected endpoints must return 401 afterwards.
    const logout = await alice('POST', '/api/auth/logout');
    assert.equal(logout.status, 200);
    const afterLogout = await alice('GET', '/api/state');
    assert.equal(afterLogout.status, 401);
    assert.equal(afterLogout.data.code, 'AUTH_REQUIRED');
  } finally {
    await srv.close();
  }
});

test('Auth: API token (Bearer) for MCP, listing/revocation, invalid token', async () => {
  // Tokens are the MCP access path; they must work in isolation and be revocable cleanly.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });

    // Create token: raw value is returned only once.
    const created = await alice('POST', '/api/auth/tokens', { label: 'MCP-Test' });
    assert.equal(created.status, 201);
    assert.match(created.data.token, /^mtd_/);
    assert.equal(created.data.label, 'MCP-Test');

    // Listing shows metadata but never the raw token.
    const listed = await alice('GET', '/api/auth/tokens');
    assert.equal(listed.status, 200);
    assert.equal(listed.data.tokens.length, 1);
    assert.equal(listed.data.tokens[0].label, 'MCP-Test');
    assert.equal('token' in listed.data.tokens[0], false);

    // Bearer token may access the protected API (MCP case).
    const bearerRes = await fetch(srv.baseUrl + '/api/state', {
      headers: { Authorization: `Bearer ${created.data.token}` },
    });
    assert.equal(bearerRes.status, 200);
    const state = await bearerRes.json();
    assert.ok(Array.isArray(state.tasks));

    // Invalid bearer must return 401.
    const bad = await fetch(srv.baseUrl + '/api/state', {
      headers: { Authorization: 'Bearer mtd_definitiv_falsch' },
    });
    assert.equal(bad.status, 401);

    // Deleting the token revokes access immediately.
    const tokenId = listed.data.tokens[0].id;
    const del = await alice('DELETE', `/api/auth/tokens/${tokenId}`);
    assert.equal(del.status, 200);

    const afterRevoke = await fetch(srv.baseUrl + '/api/state', {
      headers: { Authorization: `Bearer ${created.data.token}` },
    });
    assert.equal(afterRevoke.status, 401);

    // Unknown token ID => 404.
    const delMissing = await alice('DELETE', '/api/auth/tokens/tok_gibt_es_nicht');
    assert.equal(delMissing.status, 404);
  } finally {
    await srv.close();
  }
});

test('Auth: Bearer-Token wird als Actor "(mcp)" in der Task-History protokolliert', async () => {
  // Important for traceability: changes via MCP should be clearly marked in history.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
    const tokenRes = await alice('POST', '/api/auth/tokens', { label: 'MCP' });
    assert.equal(tokenRes.status, 201);

    // Create task via bearer token (like the MCP server).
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

    // History must carry the actor "alice (mcp)".
    const hist = await alice('GET', `/api/tasks/${created.id}/history`);
    assert.equal(hist.status, 200);
    assert.equal(hist.data.history[0].actor, 'alice (mcp)');
  } finally {
    await srv.close();
  }
});

test('Auth: Login-Rate-Limit blockt wiederholte Fehlversuche (429 + RATE_LIMITED)', async () => {
  // Brute-force protection: a small window/max is configured so the test stays fast.
  const srv = await startTestServer({ loginRateLimit: { windowMs: 60_000, max: 3 } });
  try {
    await srv.store.createUser({ username: 'alice', password: 'geheim' });
    const client = createCookieClient(srv.baseUrl);

    for (let i = 0; i < 3; i++) {
      const res = await client('POST', '/api/auth/login', { username: 'alice', password: 'falsch' });
      assert.equal(res.status, 401);
      assert.equal(res.data.code, 'INVALID_CREDENTIALS');
    }

    // Fourth attempt within the window is rejected, even with the correct password.
    const blocked = await client('POST', '/api/auth/login', { username: 'alice', password: 'geheim' });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.data.code, 'RATE_LIMITED');
    assert.match(String(blocked.data.error), /Zu viele/);
  } finally {
    await srv.close();
  }
});

test('Auth: X-Forwarded-For is ignored for rate limiting unless TRUST_PROXY is enabled', async () => {
  // Default: a client cannot evade the per-IP login limit by spoofing proxy headers.
  const srv = await startTestServer({ loginRateLimit: { windowMs: 60_000, max: 2 } });
  try {
    await srv.store.createUser({ username: 'alice', password: 'geheim' });
    const client = createCookieClient(srv.baseUrl);
    for (let i = 0; i < 2; i++) {
      const res = await client('POST', '/api/auth/login', { username: 'alice', password: 'falsch' }, { 'X-Forwarded-For': `10.0.0.${i + 1}` });
      assert.equal(res.status, 401);
    }
    const blocked = await client('POST', '/api/auth/login', { username: 'alice', password: 'falsch' }, { 'X-Forwarded-For': '10.0.0.99' });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.data.code, 'RATE_LIMITED');
  } finally {
    await srv.close();
  }

  // Explicitly trusted proxy: distinct forwarded client IPs are separate buckets.
  const trusted = await startTestServer({ trustProxy: true, loginRateLimit: { windowMs: 60_000, max: 2 } });
  try {
    await trusted.store.createUser({ username: 'alice', password: 'geheim' });
    const client = createCookieClient(trusted.baseUrl);
    for (let i = 0; i < 3; i++) {
      const res = await client('POST', '/api/auth/login', { username: 'alice', password: 'falsch' }, { 'X-Forwarded-For': `10.0.1.${i + 1}` });
      assert.equal(res.status, 401);
    }
  } finally {
    await trusted.close();
  }
});
