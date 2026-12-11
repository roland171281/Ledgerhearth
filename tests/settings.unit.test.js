'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createDatabase } = require('../server/db');
const { normalizeBackupDir, getBackupDir, setBackupDir, defaultBackupDir } = require('../server/settings');

test('settings: backup directory defaults, validates and persists', async () => {
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  try {
    await db.initSchema();
    assert.equal(await getBackupDir(db), defaultBackupDir());
    assert.throws(() => normalizeBackupDir('relative/path'), /absolut/);
    assert.throws(() => normalizeBackupDir('/'), /Wurzelverzeichnis/);
    const saved = await setBackupDir(db, '/tmp/mytodos-settings-test');
    assert.equal(saved, '/tmp/mytodos-settings-test');
    assert.equal(await getBackupDir(db), '/tmp/mytodos-settings-test');
  } finally {
    await db.close();
  }
});
