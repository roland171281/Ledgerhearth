'use strict';

/** Authenticated SSE integration coverage across two browser-like clients. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

async function setupAdminAndTarget(srv, username) {
  const setup = await fetch(`${srv.baseUrl}/api/auth/setup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'sse-admin', password: 'secret' }),
  });
  assert.equal(setup.status, 201);
  const adminCookie = setup.headers.get('set-cookie').split(';')[0];
  const target = await srv.store.createUser({ username, password: 'secret', displayName: username });
  const login = await fetch(`${srv.baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'secret' }),
  });
  assert.equal(login.status, 200);
  return { adminCookie, targetId: target.id, targetCookie: login.headers.get('set-cookie').split(';')[0] };
}

async function openUserStream(baseUrl, cookie) {
  const headers = typeof cookie === 'string' ? { Cookie: cookie } : cookie;
  const response = await fetch(`${baseUrl}/api/events`, { headers });
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: connected/);
  return reader;
}

async function postJson(baseUrl, path, headers, body) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function assertStreamClosed(reader) {
  let timer;
  try {
    const result = await Promise.race([
      reader.read(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('SSE stream did not close')), 1000); }),
    ]);
    assert.equal(result.done, true);
  } finally {
    clearTimeout(timer);
  }
}

test('SSE API delivers same-user mutations to peers and excludes the source client', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const setup = await fetch(`${srv.baseUrl}/api/auth/setup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'sse-user', password: 'secret' }),
  });
  assert.equal(setup.status, 201);
  const cookie = setup.headers.get('set-cookie').split(';')[0];
  const stream = (clientId) => fetch(`${srv.baseUrl}/api/events?clientId=${clientId}`, {
    headers: { Cookie: cookie },
  });
  const source = await stream('source-client');
  const peer = await stream('peer-client');
  const sourceReader = source.body.getReader();
  const peerReader = peer.body.getReader();
  t.after(() => { sourceReader.cancel(); peerReader.cancel(); });
  assert.match(new TextDecoder().decode((await sourceReader.read()).value), /event: connected/);
  assert.match(new TextDecoder().decode((await peerReader.read()).value), /event: connected/);

  const client = createCookieClient(srv.baseUrl);
  await client('POST', '/api/auth/login', { username: 'sse-user', password: 'secret' });
  const created = await client('POST', '/api/tasks', { title: 'SSE event', list: 'inbox' }, { 'X-Client-Id': 'source-client' });
  assert.equal(created.status, 201);
  const peerFrame = new TextDecoder().decode((await peerReader.read()).value);
  assert.match(peerFrame, /event: data-changed/);
  const dataLine = peerFrame.split('\n').find((line) => line.startsWith('data: '));
  assert.deepEqual(Object.keys(JSON.parse(dataLine.slice(6))), ['ts']);

  const sourceFrame = await Promise.race([
    sourceReader.read().then((result) => new TextDecoder().decode(result.value || new Uint8Array())),
    new Promise((resolve) => setTimeout(() => resolve('no-frame'), 100)),
  ]);
  assert.equal(sourceFrame, 'no-frame');
});

test('SSE API sends a resource-free refresh after project membership revocation', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const setup = await fetch(`${srv.baseUrl}/api/auth/setup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'sse-owner', password: 'secret' }),
  });
  assert.equal(setup.status, 201);
  const ownerCookie = setup.headers.get('set-cookie').split(';')[0];
  const owner = createCookieClient(srv.baseUrl);
  assert.equal((await owner('POST', '/api/auth/login', { username: 'sse-owner', password: 'secret' })).status, 200);
  const memberRecord = await srv.store.createUser({ username: 'sse-member', password: 'secret' });
  const project = (await owner('POST', '/api/projects', { name: 'Private revocation project' })).data;
  assert.equal((await owner('POST', `/api/projects/${project.id}/members`, {
    username: 'sse-member', role: 'viewer',
  })).status, 201);
  const memberLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'sse-member', password: 'secret' }),
  });
  const memberCookie = memberLogin.headers.get('set-cookie').split(';')[0];
  const ownerReader = await openUserStream(srv.baseUrl, ownerCookie);
  const memberReader = await openUserStream(srv.baseUrl, memberCookie);
  t.after(() => Promise.all([ownerReader.cancel(), memberReader.cancel()]));
  const revoked = await owner('DELETE', `/api/projects/${project.id}/members/${memberRecord.id}`);
  assert.equal(revoked.status, 200);
  const frame = new TextDecoder().decode((await memberReader.read()).value);
  assert.match(frame, /event: data-changed/);
  const payload = JSON.parse(frame.split('\n').find((line) => line.startsWith('data: ')).slice(6));
  assert.deepEqual(Object.keys(payload), ['ts']);
  assert.doesNotMatch(frame, new RegExp(`${project.id}|Private revocation project`));
});

test('SSE API closes a user stream after account deactivation', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const { adminCookie, targetId, targetCookie } = await setupAdminAndTarget(srv, 'sse-disabled');
  const reader = await openUserStream(srv.baseUrl, targetCookie);
  t.after(() => reader.cancel());

  const response = await fetch(`${srv.baseUrl}/api/admin/users/${targetId}`, {
    method: 'PATCH', headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ isActive: false }),
  });
  assert.equal(response.status, 200);
  await assertStreamClosed(reader);
});

test('SSE API closes a user stream after account soft deletion', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const { adminCookie, targetId, targetCookie } = await setupAdminAndTarget(srv, 'sse-deleted');
  const reader = await openUserStream(srv.baseUrl, targetCookie);
  t.after(() => reader.cancel());

  const response = await fetch(`${srv.baseUrl}/api/admin/users/${targetId}`, {
    method: 'DELETE', headers: { Cookie: adminCookie },
  });
  assert.equal(response.status, 200);
  await assertStreamClosed(reader);
});

test('SSE API closes a user stream after administrator session revocation', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const { adminCookie, targetId, targetCookie } = await setupAdminAndTarget(srv, 'sse-session-revoked');
  const sessionReader = await openUserStream(srv.baseUrl, targetCookie);
  const sessions = await fetch(`${srv.baseUrl}/api/admin/users/${targetId}/sessions/revoke`, {
    method: 'POST', headers: { Cookie: adminCookie },
  });
  assert.equal(sessions.status, 200);
  await assertStreamClosed(sessionReader);
});

test('SSE API closes a bearer stream after administrator token revocation', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const { adminCookie, targetId, targetCookie } = await setupAdminAndTarget(srv, 'sse-token-revoked');
  const tokenResponse = await postJson(srv.baseUrl, '/api/auth/tokens', { Cookie: targetCookie }, { label: 'SSE revocation' });
  assert.equal(tokenResponse.status, 201);
  const token = (await tokenResponse.json()).token;
  const tokenReader = await openUserStream(srv.baseUrl, { Authorization: `Bearer ${token}` });
  const tokens = await fetch(`${srv.baseUrl}/api/admin/users/${targetId}/tokens/revoke`, {
    method: 'POST', headers: { Cookie: adminCookie },
  });
  assert.equal(tokens.status, 200);
  await assertStreamClosed(tokenReader);
  const revokedTokenStream = await fetch(`${srv.baseUrl}/api/events`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(revokedTokenStream.status, 401);
  assert.equal((await revokedTokenStream.json()).code, 'AUTH_REQUIRED');
});

test('SSE API closes a user stream after administrator password reset', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const { adminCookie, targetId, targetCookie } = await setupAdminAndTarget(srv, 'sse-password-reset');
  const passwordReader = await openUserStream(srv.baseUrl, targetCookie);
  const reset = await postJson(srv.baseUrl, `/api/admin/users/${targetId}/password-reset`,
    { Cookie: adminCookie }, { password: 'new-secret' });
  assert.equal(reset.status, 200);
  await assertStreamClosed(passwordReader);
});

test('SSE API closes the current user stream after password change', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const setup = await fetch(`${srv.baseUrl}/api/auth/setup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'sse-self-revoked', password: 'secret' }),
  });
  const initialCookie = setup.headers.get('set-cookie').split(';')[0];

  const passwordReader = await openUserStream(srv.baseUrl, initialCookie);
  const changed = await fetch(`${srv.baseUrl}/api/auth/password`, {
    method: 'POST', headers: { Cookie: initialCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ oldPassword: 'secret', newPassword: 'new-secret' }),
  });
  assert.equal(changed.status, 200);
  await assertStreamClosed(passwordReader);
});

test('SSE API closes the current user stream after logout-all', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const setup = await fetch(`${srv.baseUrl}/api/auth/setup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'sse-logout-all', password: 'secret' }),
  });
  const freshCookie = setup.headers.get('set-cookie').split(';')[0];
  const logoutReader = await openUserStream(srv.baseUrl, freshCookie);
  const logoutAll = await fetch(`${srv.baseUrl}/api/auth/logout-all`, {
    method: 'POST', headers: { Cookie: freshCookie },
  });
  assert.equal(logoutAll.status, 200);
  await assertStreamClosed(logoutReader);
});
