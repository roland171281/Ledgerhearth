'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');
const pkg = require('../package.json');

test('Admin system API: update, backup, and explicit system authorization', async () => {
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
  const upgradeCalls = [];
  const upgradeClient = {
    enabled: true,
    start: async (body) => {
      upgradeCalls.push(body);
      return { job: { id: 'job_1', state: 'running', to: body.to, mode: body.mode } };
    },
    backup: async (body) => {
      upgradeCalls.push({ backup: body });
      return { job: { id: 'backup_1', state: 'running', action: 'backup', mode: body.mode } };
    },
    status: async () => ({ job: { id: 'job_1', state: 'succeeded', to: 'v1.1.0', mode: 'local' } }),
  };
  const srv = await startTestServer({ updateChecker, upgradeClient });
  try {
    const alice = createCookieClient(srv.baseUrl);
    const setup = await alice('POST', '/api/auth/setup', {
      username: 'alice', password: 'geheim', displayName: 'Alice',
    });
    assert.equal(setup.status, 201);

    const status = await alice('GET', '/api/admin/system');
    assert.equal(status.status, 200);
    assert.equal(status.data.version.appVersion, pkg.version);
    assert.equal(status.data.version.schemaVersion, status.data.version.latestSchemaVersion);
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

    // Upgrade start requires the confirmation header, the current password,
    // the database-appropriate mode and the host helper.
    const upgradeBody = { to: 'v1.1.0', mode: 'local', password: 'geheim' };
    const noHeader = await alice('POST', '/api/admin/system/upgrade', upgradeBody);
    assert.equal(noHeader.status, 400);
    assert.equal(noHeader.data.code, 'UPGRADE_CONFIRMATION_REQUIRED');
    const wrongPassword = await alice('POST', '/api/admin/system/upgrade', {
      ...upgradeBody, password: 'wrong',
    }, { 'X-MyTODOS-Confirm': 'upgrade' });
    assert.equal(wrongPassword.status, 403);
    assert.equal(wrongPassword.data.code, 'INVALID_CREDENTIALS');
    const wrongMode = await alice('POST', '/api/admin/system/upgrade', {
      ...upgradeBody, mode: 'podman',
    }, { 'X-MyTODOS-Confirm': 'upgrade' });
    assert.equal(wrongMode.status, 400);
    const started = await alice('POST', '/api/admin/system/upgrade', upgradeBody, {
      'X-MyTODOS-Confirm': 'upgrade',
    });
    assert.equal(started.status, 202);
    assert.equal(started.data.job.id, 'job_1');
    assert.deepEqual(upgradeCalls[0], { to: 'v1.1.0', mode: 'local' });
    const job = await alice('GET', '/api/admin/system/upgrade');
    assert.equal(job.data.job.state, 'succeeded');

    const settings = await alice('PATCH', '/api/admin/system/settings', {
      backupDir: '/tmp/mytodos-test-backups',
    });
    assert.equal(settings.status, 200);
    assert.equal(settings.data.backupDir, '/tmp/mytodos-test-backups');
    const systemAfterSettings = await alice('GET', '/api/admin/system');
    assert.equal(systemAfterSettings.data.backupDir, '/tmp/mytodos-test-backups');

    const backupNoHeader = await alice('POST', '/api/admin/system/backup', {
      mode: 'local', password: 'geheim',
    });
    assert.equal(backupNoHeader.status, 400);
    const backupWrongPassword = await alice('POST', '/api/admin/system/backup', {
      mode: 'local', password: 'wrong',
    }, { 'X-MyTODOS-Confirm': 'backup' });
    assert.equal(backupWrongPassword.status, 403);
    const backupStarted = await alice('POST', '/api/admin/system/backup', {
      mode: 'local', password: 'geheim',
    }, { 'X-MyTODOS-Confirm': 'backup' });
    assert.equal(backupStarted.status, 202);
    assert.equal(backupStarted.data.job.id, 'backup_1');
    assert.deepEqual(upgradeCalls.at(-1), { backup: { mode: 'local', backupDir: '/tmp/mytodos-test-backups' } });

    const audit = await alice('GET', '/api/admin/audit');
    assert.equal(audit.data.entries.some((e) => e.action === 'system.update_check'), true);
    assert.equal(audit.data.entries.some((e) => e.action === 'system.upgrade_start'), true);
    assert.equal(audit.data.entries.some((e) => e.action === 'system.backup_start'), true);
    assert.equal(audit.data.entries.some((e) => e.action === 'system.backup_dir'), true);

    // Members cannot read or trigger the system endpoints.
    await srv.store.createUser({ username: 'bob', password: 'bobpass', displayName: 'Bob' });
    const bob = createCookieClient(srv.baseUrl);
    assert.equal((await bob('POST', '/api/auth/login', { username: 'bob', password: 'bobpass' })).status, 200);
    assert.equal((await bob('GET', '/api/admin/system')).status, 403);
    assert.equal((await bob('POST', '/api/admin/system/update-check')).status, 403);
    assert.equal((await bob('GET', '/api/admin/system/upgrade')).status, 403);
    const callsBeforeDeniedBackup = upgradeCalls.length;
    const deniedBackup = await bob('POST', '/api/admin/system/backup', {
      mode: 'local', password: 'bobpass',
    }, { 'X-MyTODOS-Confirm': 'backup' });
    assert.equal(deniedBackup.status, 403);
    assert.equal(deniedBackup.data.code, 'FORBIDDEN');
    assert.equal(upgradeCalls.length, callsBeforeDeniedBackup);
  } finally {
    await srv.close();
  }
});
