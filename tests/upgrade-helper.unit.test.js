'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  createUpgradeHelper,
  validateTag,
  validateMode,
  validateBackupName,
  isAllowedAddress,
} = require('../scripts/upgrade-helper');

test('upgrade helper: only fixed release tags, modes and backup names are accepted', () => {
  assert.equal(validateTag('v1.2.3'), true);
  assert.equal(validateTag('1.2.3-rc.1'), true);
  assert.equal(validateTag('main'), false);
  assert.equal(validateTag('v1.2'), false);
  assert.equal(validateMode('local'), true);
  assert.equal(validateMode('podman'), true);
  assert.equal(validateMode('shell'), false);
  assert.equal(isAllowedAddress('127.0.0.1', []), true);
  assert.equal(isAllowedAddress('::1', []), true);
  assert.equal(isAllowedAddress('10.89.0.4', ['10.0.0.0/8']), true);
  assert.equal(isAllowedAddress('192.168.1.4', ['10.0.0.0/8']), false);
  assert.equal(isAllowedAddress('203.0.113.4', ['10.0.0.0/8']), false);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-helper-'));
  try {
    fs.mkdirSync(path.join(root, 'backup-one'));
    fs.writeFileSync(path.join(root, 'backup-one', 'manifest.json'), '{}');
    assert.equal(validateBackupName('backup-one', root), true);
    assert.equal(validateBackupName('../backup-one', root), false);
    assert.equal(validateBackupName('missing', root), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('upgrade helper: authenticated fixed API runs one job at a time', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-helper-api-'));
  let release;
  const calls = [];
  const helper = createUpgradeHelper({
    token: 'helper-secret',
    port: 0,
    root,
    backupDir: path.join(root, 'backups'),
    runUpgrade: async (args, job, env) => {
      calls.push({ args, env });
      await new Promise((resolve) => { release = resolve; });
    },
  });
  try {
    await new Promise((resolve) => helper.server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${helper.server.address().port}`;
    const headers = { Authorization: 'Bearer helper-secret', 'Content-Type': 'application/json' };

    assert.equal((await fetch(base + '/status')).status, 401);
    assert.equal((await fetch(base + '/status', { headers })).status, 200);

    const started = await fetch(base + '/apply', {
      method: 'POST',
      headers,
      body: JSON.stringify({ to: 'v1.2.3', mode: 'local' }),
    });
    assert.equal(started.status, 202);
    assert.equal(calls.length, 1);
    assert.match(calls[0].args.join(' '), /scripts\/upgrade\.js apply --mode local --to v1\.2\.3 --yes/);

    const busy = await fetch(base + '/apply', {
      method: 'POST',
      headers,
      body: JSON.stringify({ to: 'v1.2.4', mode: 'local' }),
    });
    assert.equal(busy.status, 409);

    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const status = await (await fetch(base + '/status', { headers })).json();
    assert.equal(status.job.state, 'succeeded');
    assert.equal(status.job.to, 'v1.2.3');

    // Manual backup uses the configured directory via the child environment.
    release = null;
    const backup = await fetch(base + '/backup', {
      method: 'POST',
      headers,
      body: JSON.stringify({ mode: 'local', backupDir: path.join(root, 'exported') }),
    });
    assert.equal(backup.status, 202);
    assert.match(calls[1].args.join(' '), /scripts\/upgrade\.js backup --mode local/);
    assert.equal(calls[1].env.MYTODOS_BACKUP_DIR, path.join(root, 'exported'));
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const backupStatus = await (await fetch(base + '/status', { headers })).json();
    assert.equal(backupStatus.job.action, 'backup');
    assert.equal(backupStatus.job.state, 'succeeded');
  } finally {
    await helper.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
