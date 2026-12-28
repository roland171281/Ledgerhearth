'use strict';

/** Opaque preservation-token actor/resource/content binding. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDocumentPreservation } = require('../server/services/document-preservation');

test('document preservation tokens restore only unchanged content for their actor and resource', () => {
  let now = 100;
  assert.throws(() => createDocumentPreservation(null), /requires a shared secret/);
  const service = createDocumentPreservation('shared-test-secret', () => now);
  assert.equal(service.issue('alice', 'task:t1:note', 'same', 'same'), null);
  assert.equal(service.restore('alice', 'task:t1:note', 'x', null), 'x');
  const token = service.issue('alice', 'task:t1:note', '<a href="#page-p1">x</a>', 'x');
  assert.equal(typeof token, 'string');
  assert.doesNotMatch(token, /page-p1/);
  assert.equal(service.restore('alice', 'task:t1:note', 'x', token), '<a href="#page-p1">x</a>');
  assert.equal(service.restore('bob', 'task:t1:note', 'x', token), 'x');
  assert.equal(service.restore('alice', 'task:t2:note', 'x', token), 'x');
  assert.equal(service.restore('alice', 'task:t1:note', 'edited', token), 'edited');
  assert.equal(service.restore('alice', 'task:t1:note', 'x', `${token}.tampered`), 'x');
  assert.equal(service.restore('alice', 'task:t1:note', 'x', 'bad'), 'x');
  const [nonce, , ciphertext] = token.split('.');
  const invalidTag = Buffer.alloc(16).toString('base64url');
  assert.equal(service.restore('alice', 'task:t1:note', 'x', `${nonce}.${invalidTag}.${ciphertext}`), 'x');
  now += 10 * 60 * 1000 + 1;
  assert.equal(service.restore('alice', 'task:t1:note', 'x', token), 'x');
});
