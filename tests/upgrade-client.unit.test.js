'use strict';

/** Host-upgrade helper client request and error mapping coverage. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createUpgradeClient } = require('../server/upgrade-client');

test('upgrade client: disabled helper returns stable 503 error', async () => {
  const client = createUpgradeClient({ baseUrl: '', token: '', fetchImpl: async () => ({ ok: true }) });
  await assert.rejects(client.status(), (error) => {
    assert.equal(error.status, 503);
    assert.equal(error.code, 'UPGRADE_HELPER_DISABLED');
    return true;
  });
});

test('upgrade client: sends authenticated JSON request to configured helper', async () => {
  let request;
  const client = createUpgradeClient({
    baseUrl: 'http://127.0.0.1:8123/',
    token: 'test-token',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ accepted: true }) };
    },
  });

  assert.deepEqual(await client.start({ to: 'v1.2.3', mode: 'local' }), { accepted: true });
  assert.equal(request.url, 'http://127.0.0.1:8123/apply');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers.Authorization, 'Bearer test-token');
  assert.equal(request.options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(request.options.body), { to: 'v1.2.3', mode: 'local' });
});

test('upgrade client: network and malformed helper errors become stable 502 errors', async (t) => {
  const options = { baseUrl: 'http://helper.test', token: 'token' };
  await t.test('network failure', async () => {
    const client = createUpgradeClient({ ...options, fetchImpl: async () => { throw new Error('offline'); } });
    await assert.rejects(client.status(), (error) => {
      assert.equal(error.status, 502);
      assert.equal(error.code, 'UPGRADE_HELPER_ERROR');
      assert.match(error.message, /offline/);
      return true;
    });
  });
  await t.test('malformed error response', async () => {
    const client = createUpgradeClient({
      ...options,
      fetchImpl: async () => ({ ok: false, status: 500, json: async () => { throw new Error('invalid JSON'); } }),
    });
    await assert.rejects(client.status(), (error) => {
      assert.equal(error.status, 502);
      assert.equal(error.code, 'UPGRADE_HELPER_ERROR');
      return true;
    });
  });
});

test('upgrade client: helper conflict preserves UPGRADE_IN_PROGRESS code', async () => {
  const client = createUpgradeClient({
    baseUrl: 'http://helper.test',
    token: 'token',
    fetchImpl: async () => ({ ok: false, status: 409, json: async () => ({ error: 'Upgrade already running' }) }),
  });
  await assert.rejects(client.start({ to: 'v1.2.3', mode: 'local' }), (error) => {
    assert.equal(error.status, 409);
    assert.equal(error.code, 'UPGRADE_IN_PROGRESS');
    assert.equal(error.message, 'Upgrade already running');
    return true;
  });
});
