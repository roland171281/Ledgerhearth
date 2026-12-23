'use strict';

/** Authenticated SSE integration coverage across two browser-like clients. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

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
  assert.match(peerFrame, /"reason":"task:create"/);

  const sourceFrame = await Promise.race([
    sourceReader.read().then((result) => new TextDecoder().decode(result.value || new Uint8Array())),
    new Promise((resolve) => setTimeout(() => resolve('no-frame'), 100)),
  ]);
  assert.equal(sourceFrame, 'no-frame');
});
