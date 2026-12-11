'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  CONFIG,
  parseArgs,
  hashDir,
  verifyDirCopy,
  verifySqlDump,
  verifyBackup,
  exportBackup,
  backupLocal,
  restoreLocal,
  composeArgs,
} = require('../scripts/upgrade.js');

test('upgrade: CLI parsing and required flags', () => {
  const opts = parseArgs(['apply', '--to', 'v0.3.0', '--mode', 'podman', '--yes', '--no-fetch']);
  assert.equal(opts.command, 'apply');
  assert.equal(opts.to, 'v0.3.0');
  assert.equal(opts.mode, 'podman');
  assert.equal(opts.yes, true);
  assert.equal(opts.noFetch, true);
  assert.equal(parseArgs(['--help']).command, 'help');
  assert.throws(() => parseArgs(['apply', '--mode', 'ftp']), /Unknown mode/);
  assert.throws(() => parseArgs(['explode']), /Unknown command/);
});

test('upgrade: directory backups are verified byte-for-byte', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-upgrade-'));
  try {
    const source = path.join(root, 'source');
    const copy = path.join(root, 'copy');
    fs.mkdirSync(path.join(source, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(source, 'a.txt'), 'alpha');
    fs.writeFileSync(path.join(source, 'nested', 'b.bin'), Buffer.from([0, 1, 2, 3]));
    fs.cpSync(source, copy, { recursive: true });

    const hash = hashDir(source);
    assert.equal(hash, hashDir(copy));
    assert.deepEqual(verifyDirCopy(source, copy), { hash, files: 2 });

    fs.writeFileSync(path.join(copy, 'a.txt'), 'tampered');
    assert.throws(() => verifyDirCopy(source, copy), /verification failed/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('upgrade: backup manifest verification rejects a changed PGlite copy', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-upgrade-manifest-'));
  try {
    const copy = path.join(root, 'copy');
    fs.mkdirSync(copy);
    fs.writeFileSync(path.join(copy, 'data.db'), 'consistent');
    const manifest = { kind: 'pglite', copy, hash: hashDir(copy) };
    assert.equal(verifyBackup(manifest).hash, manifest.hash);
    fs.writeFileSync(path.join(copy, 'data.db'), 'changed');
    assert.throws(() => verifyBackup(manifest), /verification failed/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('upgrade: PostgreSQL dumps must be non-empty and recognizable', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-upgrade-sql-'));
  try {
    const good = path.join(root, 'good.sql');
    fs.writeFileSync(good, '--\n-- PostgreSQL database dump\n--\n' + 'x'.repeat(200));
    const result = verifySqlDump(good);
    assert.equal(result.bytes > 100, true);
    assert.equal(result.hash.length, 64);

    const bad = path.join(root, 'bad.sql');
    fs.writeFileSync(bad, 'not a dump');
    assert.throws(() => verifySqlDump(bad), /verification failed/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('upgrade: PGlite backup and restore keep the data directory intact', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-upgrade-pglite-'));
  const original = { ...CONFIG };
  try {
    const dataDir = path.join(root, 'data');
    fs.mkdirSync(path.join(dataDir, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'base.db'), 'before-upgrade');
    fs.writeFileSync(path.join(dataDir, 'nested', 'wal.log'), 'wal');

    Object.assign(CONFIG, {
      dataDir,
      backupDir: path.join(root, 'backups'),
      pidFile: path.join(root, 'server.pid'),
      versionUrl: 'http://127.0.0.1:1/api/version',
      healthUrl: 'http://127.0.0.1:1/healthz',
    });

    const backup = await backupLocal({ appVersion: 'test', schemaVersion: '008' }, { restart: false });
    assert.equal(fs.existsSync(path.join(backup.dir, 'manifest.json')), true);
    assert.equal(backup.manifest.files, 2);
    assert.equal(verifyBackup(backup.manifest).hash, backup.manifest.hash);

    // Simulate a broken upgrade, then restore the verified copy.
    fs.writeFileSync(path.join(dataDir, 'base.db'), 'after-upgrade');
    fs.rmSync(path.join(dataDir, 'nested'), { recursive: true, force: true });
    await restoreLocal(backup.manifest);
    assert.equal(fs.readFileSync(path.join(dataDir, 'base.db'), 'utf8'), 'before-upgrade');
    assert.equal(fs.readFileSync(path.join(dataDir, 'nested', 'wal.log'), 'utf8'), 'wal');
  } finally {
    Object.assign(CONFIG, original);
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('upgrade: compose file/project flags stay before the subcommand', () => {
  const original = { ...CONFIG };
  try {
    CONFIG.composeCmd = ['podman', 'compose'];
    CONFIG.composeProject = 'mytodos-test-postgres';
    CONFIG.composeFile = '/tmp/test-env/compose.postgres.yml';
    assert.deepEqual(composeArgs(['up', '-d', 'app']), [
      'compose', '-p', 'mytodos-test-postgres',
      '-f', '/tmp/test-env/compose.postgres.yml',
      'up', '-d', 'app',
    ]);
    CONFIG.composeProject = null;
    CONFIG.composeFile = null;
    assert.deepEqual(composeArgs(['exec', '-T', 'db']), ['compose', 'exec', '-T', 'db']);
  } finally {
    Object.assign(CONFIG, original);
  }
});


test('upgrade: backup export writes tar.gz for PGlite and gzip for PostgreSQL', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-upgrade-export-'));
  try {
    const pgliteDir = path.join(root, 'pglite-backup');
    fs.mkdirSync(path.join(pgliteDir, 'pglite'), { recursive: true });
    fs.writeFileSync(path.join(pgliteDir, 'pglite', 'db'), 'data');
    fs.writeFileSync(path.join(pgliteDir, 'manifest.json'), '{}');
    const pgliteOut = path.join(root, 'out', 'pglite.tar.gz');
    const pglite = await exportBackup({
      dir: pgliteDir,
      manifest: { kind: 'pglite' },
    }, pgliteOut);
    assert.equal(fs.existsSync(pgliteOut), true);
    assert.equal(pglite.bytes > 0, true);
    assert.equal(pglite.hash.length, 64);

    const sql = path.join(root, 'database.sql');
    fs.writeFileSync(sql, '-- PostgreSQL database dump\n' + 'x'.repeat(200));
    const pgOut = path.join(root, 'out', 'database.sql.gz');
    const pg = await exportBackup({
      manifest: { kind: 'postgres', file: sql },
    }, pgOut);
    assert.equal(fs.existsSync(pgOut), true);
    assert.equal(require('zlib').gunzipSync(fs.readFileSync(pgOut)).toString('utf8').includes('PostgreSQL database dump'), true);
    assert.equal(pg.bytes > 0, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
