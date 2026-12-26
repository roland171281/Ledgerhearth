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
  const response = await fetch(`${baseUrl}/api/events`, { headers: { Cookie: cookie } });
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: connected/);
  return reader;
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
