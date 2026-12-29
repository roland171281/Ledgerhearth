'use strict';

/** Focused lifecycle and delivery coverage for the per-user SSE hub. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createSseHub } = require('../server/services/sse-hub');
const { createStateRoutes } = require('../server/routes/state-routes');

function client() {
  const req = new EventEmitter();
  const writes = [];
  const res = Object.assign(new EventEmitter(), {
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    write(chunk) { writes.push(chunk); },
    end() { this.ended = true; },
  });
  return { req, res, writes };
}

test('SSE hub isolates users, excludes matching client, cleans disconnects and closes streams', () => {
  const hub = createSseHub();
  const a = client();
  const b = client();
  const otherUser = client();
  hub.subscribe(a.req, a.res, 'user-a', 'client-a');
  hub.subscribe(b.req, b.res, 'user-a', 'client-b');
  hub.subscribe(otherUser.req, otherUser.res, 'user-b', 'client-c');

  hub.broadcast('user-a', 'changed', { taskId: 't1' }, 'client-a');
  assert.equal(a.writes.some((frame) => frame.includes('event: changed')), false);
  assert.ok(b.writes.some((frame) => frame.includes('event: changed') && frame.includes('t1')));
  assert.equal(otherUser.writes.some((frame) => frame.includes('event: changed')), false);

  b.req.emit('close');
  hub.broadcast('user-a', 'after-disconnect', {});
  assert.equal(b.writes.some((frame) => frame.includes('after-disconnect')), false);
  assert.ok(a.writes.some((frame) => frame.includes('after-disconnect')));

  hub.close();
  assert.equal(a.res.ended, true);
  assert.equal(otherUser.res.ended, true);
  const before = a.writes.length;
  hub.broadcast('user-a', 'after-shutdown', {});
  assert.equal(a.writes.length, before);
});

test('SSE hub closes only the selected user streams', () => {
  const hub = createSseHub();
  const revoked = client();
  const sameUser = client();
  const otherUser = client();
  hub.subscribe(revoked.req, revoked.res, 'revoked');
  hub.subscribe(sameUser.req, sameUser.res, 'revoked');
  hub.subscribe(otherUser.req, otherUser.res, 'other');

  hub.closeUser('revoked');
  hub.broadcast('revoked', 'after-revocation');
  assert.equal(revoked.res.ended, true);
  assert.equal(sameUser.res.ended, true);
  assert.equal(otherUser.res.ended, undefined);
  assert.equal(revoked.writes.some((frame) => frame.includes('after-revocation')), false);
  hub.close();
});

test('SSE hub keeps a replacement user set after an old close callback', () => {
  const hub = createSseHub();
  const oldClient = client();
  hub.subscribe(oldClient.req, oldClient.res, 'reused-user');
  hub.closeUser('reused-user');

  const newClient = client();
  hub.subscribe(newClient.req, newClient.res, 'reused-user');
  oldClient.res.emit('close');
  hub.broadcast('reused-user', 'still-connected');

  assert.ok(newClient.writes.some((frame) => frame.includes('event: still-connected')));
  hub.close();
});

test('SSE route rejects a pending bearer subscription after token revocation', async () => {
  const hub = createSseHub();
  let markLookupStarted;
  let finishLookup;
  const lookupStarted = new Promise((resolve) => { markLookupStarted = resolve; });
  const authentication = new Promise((resolve) => { finishLookup = resolve; });
  const routes = createStateRoutes({
    sse: hub,
    store: {},
    auth: { authenticateRequest() { markLookupStarted(); return authentication; } },
  });
  const req = new EventEmitter();
  const res = Object.assign(new EventEmitter(), {
    writeHead(status) { this.status = status; },
    setHeader() {},
    end(body) { this.body = body; },
  });

  const handling = routes.handle({
    req, res, url: new URL('http://localhost/api/events'), method: 'GET',
    pathname: '/api/events', userId: 'revoked-user',
    session: { authType: 'token', user: { session_version: 4 } },
  });
  await lookupStarted;
  hub.closeUser('revoked-user');
  finishLookup({ user: { id: 'revoked-user', session_version: 4 }, authType: 'token' });
  assert.equal(await handling, true);

  assert.equal(res.status, 401);
  assert.equal(JSON.parse(res.body).code, 'AUTH_REQUIRED');
  hub.close();
});

test('SSE route rejects a pending bearer subscription when token revalidation fails', async () => {
  const hub = createSseHub();
  let markLookupStarted;
  let finishLookup;
  const lookupStarted = new Promise((resolve) => { markLookupStarted = resolve; });
  const authentication = new Promise((resolve) => { finishLookup = resolve; });
  const routes = createStateRoutes({
    sse: hub,
    store: {},
    auth: { authenticateRequest() { markLookupStarted(); return authentication; } },
  });
  const req = new EventEmitter();
  const res = Object.assign(new EventEmitter(), {
    writeHead(status) { this.status = status; },
    setHeader() {},
    end(body) { this.body = body; },
  });
  const handling = routes.handle({
    req, res, url: new URL('http://localhost/api/events'), method: 'GET',
    pathname: '/api/events', userId: 'deleted-token-user',
    session: { authType: 'token', user: { session_version: 2 } },
  });

  await lookupStarted;
  hub.closeUser('deleted-token-user');
  finishLookup(null);
  assert.equal(await handling, true);
  assert.equal(res.status, 401);
  assert.equal(JSON.parse(res.body).code, 'AUTH_REQUIRED');
  hub.close();
});

test('SSE route rejects a stale session after account reactivation', async () => {
  const hub = createSseHub();
  hub.closeUser('reactivated-user');
  const routes = createStateRoutes({
    sse: hub,
    store: {},
    auth: { async authenticateRequest() {
      return { user: { id: 'reactivated-user', session_version: 5 }, authType: 'cookie' };
    } },
  });
  const req = new EventEmitter();
  const res = Object.assign(new EventEmitter(), {
    writeHead(status) { this.status = status; },
    setHeader() {},
    end(body) { this.body = body; },
  });

  await routes.handle({
    req, res, url: new URL('http://localhost/api/events'), method: 'GET',
    pathname: '/api/events', userId: 'reactivated-user',
    session: { authType: 'cookie', user: { session_version: 4 } },
  });

  assert.equal(res.status, 401);
  assert.equal(JSON.parse(res.body).code, 'AUTH_REQUIRED');
  hub.close();
});

test('SSE route does not retain a client that disconnects during account revalidation', async () => {
  const hub = createSseHub();
  let markLookupStarted;
  let finishLookup;
  const lookupStarted = new Promise((resolve) => { markLookupStarted = resolve; });
  const authentication = new Promise((resolve) => { finishLookup = resolve; });
  const routes = createStateRoutes({
    sse: hub,
    store: {},
    auth: { authenticateRequest() { markLookupStarted(); return authentication; } },
  });
  const req = new EventEmitter();
  const res = Object.assign(new EventEmitter(), {
    writeHead(status) { this.status = status; },
    setHeader() {},
    end(body) { this.body = body; },
  });
  const handling = routes.handle({
    req, res, url: new URL('http://localhost/api/events'), method: 'GET',
    pathname: '/api/events', userId: 'disconnected-user', session: { user: { session_version: 1 } },
  });

  await lookupStarted;
  res.destroyed = true;
  res.emit('close');
  finishLookup({ user: { id: 'disconnected-user', session_version: 1 }, authType: 'cookie' });
  assert.equal(await handling, true);
  assert.equal(res.status, undefined);
  assert.equal(res.body, undefined);
  hub.close();
});
