'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createSystemStatus } = require('../server/system-status');

test('system status: newest verified backup and last upgrade from the audit log', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-system-status-'));
  const backupDir = path.join(root, 'backups');
  try {
    fs.mkdirSync(path.join(backupDir, 'old'), { recursive: true });
    fs.mkdirSync(path.join(backupDir, 'new'), { recursive: true });
    fs.writeFileSync(path.join(backupDir, 'old', 'manifest.json'), JSON.stringify({
      kind: 'pglite', createdAt: '2026-12-09T10:00:00Z', fromAppVersion: '0.1.0', hash: 'old',
    }));
    fs.writeFileSync(path.join(backupDir, 'new', 'manifest.json'), JSON.stringify({
      kind: 'postgres', createdAt: '2026-12-10T10:00:00Z', fromAppVersion: '0.2.0', fromSchemaVersion: '008', hash: 'new',
    }));
    fs.writeFileSync(path.join(backupDir, 'upgrade-audit.jsonl'), [
      JSON.stringify({ at: '2026-12-10T10:01:00Z', action: 'apply.start', fromCommit: 'a'.repeat(40), toCommit: 'b'.repeat(40) }),
      JSON.stringify({ at: '2026-12-10T10:02:00Z', action: 'apply.success', fromCommit: 'a'.repeat(40), toCommit: 'b'.repeat(40) }),
    ].join('\n'));

    const status = createSystemStatus({ backupDir, auditFile: path.join(backupDir, 'upgrade-audit.jsonl') }).read();
    assert.equal(status.lastBackup.dir, 'new');
    assert.equal(status.lastBackup.kind, 'postgres');
    assert.equal(status.lastBackup.verified, true);
    assert.equal(status.lastUpgrade.action, 'apply.success');
    assert.equal(status.lastUpgrade.incomplete, false);
    assert.match(status.upgradeCommands.podman, /--mode podman/);
    assert.match(status.upgradeCommands.local, /--mode local/);

    // A start without a terminal entry is surfaced as incomplete.
    fs.appendFileSync(path.join(backupDir, 'upgrade-audit.jsonl'), '\n' + JSON.stringify({
      at: '2026-12-10T10:03:00Z', action: 'apply.start', fromCommit: 'b'.repeat(40), toCommit: 'c'.repeat(40),
    }));
    const incomplete = createSystemStatus({ backupDir, auditFile: path.join(backupDir, 'upgrade-audit.jsonl') }).read();
    assert.equal(incomplete.lastUpgrade.action, 'apply.start');
    assert.equal(incomplete.lastUpgrade.incomplete, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
