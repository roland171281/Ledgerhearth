'use strict';

/** Focused lifecycle and delivery coverage for the per-user SSE hub. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createSseHub } = require('../server/services/sse-hub');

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
