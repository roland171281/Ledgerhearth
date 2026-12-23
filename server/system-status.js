'use strict';

const fs = require('fs');
const path = require('path');
const { getEnv } = require('./config/env');

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function readAuditTail(file, maxBytes = 512 * 1024) {
  try {
    const stat = fs.statSync(file);
    const start = Math.max(0, stat.size - maxBytes);
    const fd = fs.openSync(file, 'r');
    const buffer = Buffer.allocUnsafe(stat.size - start);
    try {
      fs.readSync(fd, buffer, 0, buffer.length, start);
    } finally {
      fs.closeSync(fd);
    }
    return buffer.toString('utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function createSystemStatus(options = {}) {
  const root = options.root || path.resolve(__dirname, '..');
  const backupDir = options.backupDir || getEnv('MYTODOS_BACKUP_DIR') || path.join(root, 'backups');
  const auditFile = options.auditFile || path.join(backupDir, 'upgrade-audit.jsonl');

  function readBackups(dir = backupDir) {
    try {
      return fs.readdirSync(dir)
        .map((name) => {
          const manifest = readJson(path.join(dir, name, 'manifest.json'));
          if (!manifest) return null;
          return {
            dir: name,
            kind: manifest.kind || null,
            createdAt: manifest.createdAt || null,
            fromAppVersion: manifest.fromAppVersion || null,
            fromSchemaVersion: manifest.fromSchemaVersion || null,
            fromCommit: manifest.fromCommit || null,
            toCommit: manifest.toCommit || null,
            hash: manifest.hash || null,
            bytes: manifest.bytes || null,
            files: manifest.files || null,
            verified: Boolean(manifest.hash || manifest.bytes),
          };
        })
        .filter(Boolean)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    } catch {
      return [];
    }
  }

  function readLastUpgrade() {
    const entries = readAuditTail(auditFile)
      .filter((entry) => /^(apply|rollback)\./.test(entry.action || ''));
    if (!entries.length) return null;
    const last = entries[entries.length - 1];
    return {
      ...last,
      // A start without a terminal entry usually means the process crashed.
      incomplete: /\.start$/.test(last.action || ''),
    };
  }

  return {
    backupDir,
    read(options = {}) {
      const activeBackupDir = options.backupDir || backupDir;
      const backups = readBackups(activeBackupDir);
      return {
        lastBackup: backups[0] || null,
        backups: backups.slice(0, 5),
        lastUpgrade: readLastUpgrade(),
        upgradeCommands: {
          podman: 'node scripts/upgrade.js apply --mode podman --to <tag> --yes',
          local: 'node scripts/upgrade.js apply --mode local --to <tag> --yes',
        },
      };
    },
  };
}

module.exports = { createSystemStatus, readAuditTail };
