'use strict';

/** Public first-admin setup race tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Auth matrix: concurrent first setup requests create exactly one administrator', async () => {
  const srv = await startTestServer();
  try {
    const first = createCookieClient(srv.baseUrl);
    const second = createCookieClient(srv.baseUrl);
    const results = await Promise.all([
      first('POST', '/api/auth/setup', { username: 'first-admin', password: 'secret' }),
      second('POST', '/api/auth/setup', { username: 'second-admin', password: 'secret' }),
    ]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 403]);
    assert.equal(await srv.store.countUsers(), 1);
    assert.equal(await srv.store.countActiveAdmins(), 1);
  } finally {
    await srv.close();
  }
});
