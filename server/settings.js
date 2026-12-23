'use strict';

const path = require('path');
const { getEnv } = require('./config/env');

const ROOT = path.resolve(__dirname, '..');

function defaultBackupDir() {
  const configured = getEnv('MYTODOS_BACKUP_DIR');
  return configured
    ? path.resolve(configured)
    : path.join(ROOT, 'backups');
}

function normalizeBackupDir(value) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new Error('Backup-Verzeichnis fehlt oder ist ungültig');
  }
  const resolved = path.resolve(value.trim());
  if (!path.isAbsolute(value.trim())) throw new Error('Backup-Verzeichnis muss absolut sein');
  if (resolved === path.parse(resolved).root) throw new Error('Backup-Verzeichnis darf nicht das Wurzelverzeichnis sein');
  return resolved;
}

async function getBackupDir(db, fallback = defaultBackupDir()) {
  try {
    const res = await db.query("SELECT value FROM app_meta WHERE key = 'backup_dir'");
    if (res.rows[0] && res.rows[0].value) return normalizeBackupDir(res.rows[0].value);
  } catch {
    // app_meta may not exist during very early bootstrap.
  }
  return fallback;
}

async function setBackupDir(db, value) {
  const dir = normalizeBackupDir(value);
  await db.query(
    `INSERT INTO app_meta (key, value, updated_at)
     VALUES ('backup_dir', $1, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [dir]
  );
  return dir;
}

module.exports = { ROOT, defaultBackupDir, normalizeBackupDir, getBackupDir, setBackupDir };
