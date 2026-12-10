'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');
const pkg = require('../package.json');

test('Admin system API: version/status and explicit update check', async () => {
  const calls = [];
  const updateChecker = {
    peek: () => null,
    check: async (opts) => {
      calls.push(opts);
      return {
        enabled: true,
        checkedAt: '2026-12-10T12:00:00Z',
        repo: 'owner/repo',
        latest: { version: '0.3.0', tag: 'v0.3.0', body: 'Notes', htmlUrl: 'https://example.test' },
        updateAvailable: true,
        error: null,
      };
    },
  };
  const srv = await startTestServer({ updateChecker });
  try {
    const alice = createCookieClient(srv.baseUrl);
    const setup = await alice('POST', '/api/auth/setup', {
      username: 'alice', password: 'geheim', displayName: 'Alice',
    });
    assert.equal(setup.status, 201);

    const status = await alice('GET', '/api/admin/system');
    assert.equal(status.status, 200);
    assert.equal(status.data.version.appVersion, pkg.version);
    assert.equal(status.data.version.schemaVersion, '008');
    assert.equal(status.data.update, null);
    assert.match(status.data.upgradeCommands.podman, /--mode podman/);
    assert.equal(status.data.lastBackup, null);

    const checked = await alice('POST', '/api/admin/system/update-check');
    assert.equal(checked.status, 200);
    assert.equal(checked.data.update.updateAvailable, true);
    assert.equal(checked.data.update.latest.tag, 'v0.3.0');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].currentVersion, pkg.version);
    assert.equal(calls[0].force, true);

    const audit = await alice('GET', '/api/admin/audit');
    assert.equal(audit.data.entries.some((e) => e.action === 'system.update_check'), true);

    // Members cannot read or trigger the system endpoints.
    await srv.store.createUser({ username: 'bob', password: 'bobpass', displayName: 'Bob' });
    const bob = createCookieClient(srv.baseUrl);
    assert.equal((await bob('POST', '/api/auth/login', { username: 'bob', password: 'bobpass' })).status, 200);
    assert.equal((await bob('GET', '/api/admin/system')).status, 403);
    assert.equal((await bob('POST', '/api/admin/system/update-check')).status, 403);
  } finally {
    await srv.close();
  }
});
