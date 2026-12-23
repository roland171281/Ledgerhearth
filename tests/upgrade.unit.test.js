'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');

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
const { apply, rollback } = require('../scripts/upgrade/apply');
const { restorePodman } = require('../scripts/upgrade/backup');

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

test('upgrade: PostgreSQL manifest detects tampering and restore verifies before destructive commands', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-upgrade-postgres-'));
  const original = { ...CONFIG };
  const calls = path.join(root, 'calls.log');
  const compose = path.join(root, 'compose');
  const dump = path.join(root, 'database.sql');
  try {
    fs.writeFileSync(dump, '-- PostgreSQL database dump\n' + 'x'.repeat(200));
    const verified = verifySqlDump(dump);
    const manifest = { kind: 'postgres', file: dump, hash: verified.hash, bytes: verified.bytes };
    fs.writeFileSync(compose, '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "$TEST_COMPOSE_CALLS"\ncase "$*" in *psql*) [ "$TEST_FAIL_PSQL" = 1 ] && exit 1 ;; esac\nexit 0\n');
    fs.chmodSync(compose, 0o755);
    Object.assign(CONFIG, { root, composeCmd: [compose], composeProject: null, composeFile: null, composeAppService: 'app' });
    process.env.TEST_COMPOSE_CALLS = calls;
    assert.deepEqual(verifyBackup(manifest), verified);

    fs.appendFileSync(dump, '-- tampered after backup --\n');
    await assert.rejects(restorePodman(manifest), /hash differs/);
    assert.equal(fs.existsSync(calls), false, 'unverified dump must not reach database stop/drop/restore commands');
    fs.writeFileSync(dump, '-- PostgreSQL database dump\n' + 'x'.repeat(200));

    await restorePodman(manifest);
    process.env.TEST_FAIL_PSQL = '1';
    await assert.rejects(restorePodman(manifest), /psql restore failed/);
    process.env.TEST_FAIL_PSQL = '';
    const commands = fs.readFileSync(calls, 'utf8');
    assert.equal((commands.match(/stop app/g) || []).length, 2);
    assert.equal((commands.match(/dropdb/g) || []).length, 2);
    assert.equal((commands.match(/ON_ERROR_STOP=1/g) || []).length, 2);
  } finally {
    delete process.env.TEST_COMPOSE_CALLS;
    delete process.env.TEST_FAIL_PSQL;
    Object.assign(CONFIG, original);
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

test('upgrade: failed target health check restores the verified backup and previous commit', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-upgrade-rollback-'));
  const original = { ...CONFIG };
  const dataDir = path.join(root, 'data');
  const repoDir = path.join(root, 'repo');
  const stateFile = path.join(root, 'server-state');
  const startsFile = path.join(root, 'starts');
  let server;

  try {
    fs.mkdirSync(repoDir);
    execFileSync('git', ['init', '-q', repoDir]);
    execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'upgrade-test@example.invalid']);
    execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'Upgrade Test']);
    fs.writeFileSync(path.join(repoDir, 'release.txt'), 'previous');
    execFileSync('git', ['-C', repoDir, 'add', '.']);
    execFileSync('git', ['-C', repoDir, 'commit', '-qm', 'previous release']);
    const previousCommit = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    fs.writeFileSync(path.join(repoDir, 'release.txt'), 'broken target');
    execFileSync('git', ['-C', repoDir, 'commit', '-qam', 'target release']);
    const targetCommit = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    execFileSync('git', ['-C', repoDir, 'checkout', '-q', previousCommit]);

    fs.mkdirSync(dataDir);
    fs.writeFileSync(path.join(dataDir, 'database.data'), 'verified-before-upgrade');
    fs.writeFileSync(stateFile, previousCommit);
    fs.writeFileSync(startsFile, '0');
    server = http.createServer((req, res) => {
      const state = fs.readFileSync(stateFile, 'utf8').trim();
      if (state === 'down') {
        res.writeHead(503).end();
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(req.url === '/healthz'
        ? { ok: true }
        : { compatible: true, commit: state, appVersion: 'test', schemaVersion: '019' }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const statePath = JSON.stringify(stateFile);
    const startsPath = JSON.stringify(startsFile);
    const repoPath = JSON.stringify(repoDir);

    Object.assign(CONFIG, {
      root: repoDir,
      dataDir,
      backupDir: path.join(root, 'backups'),
      pidFile: path.join(root, 'server.pid'),
      logFile: path.join(root, 'server.log'),
      versionUrl: `http://127.0.0.1:${address.port}/api/version`,
      healthUrl: `http://127.0.0.1:${address.port}/healthz`,
      timeoutMs: 50,
      stopCmd: `printf down > ${statePath}`,
      startCmd: `count=$(cat ${startsPath}); count=$((count + 1)); printf %s "$count" > ${startsPath}; if [ "$count" = 1 ]; then printf unhealthy-target > ${statePath}; else git -C ${repoPath} rev-parse HEAD > ${statePath}; fi`,
    });

    await assert.rejects(apply({ command: 'apply', to: targetCommit, mode: 'local', yes: true, noFetch: true }), /Healthcheck failed/);
    assert.equal(execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), previousCommit);
    assert.equal(fs.readFileSync(path.join(repoDir, 'release.txt'), 'utf8'), 'previous');
    assert.equal(fs.readFileSync(path.join(dataDir, 'database.data'), 'utf8'), 'verified-before-upgrade');
    assert.equal(fs.readFileSync(startsFile, 'utf8'), '2');
    const audit = fs.readFileSync(path.join(CONFIG.backupDir, 'upgrade-audit.jsonl'), 'utf8');
    assert.match(audit, /"action":"apply.failed"/);
    assert.match(audit, /"action":"rollback.success"/);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    Object.assign(CONFIG, original);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('upgrade: failed pre-backup step restarts the live local server once and releases its lock', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-upgrade-prebackup-'));
  const original = { ...CONFIG };
  const repoDir = path.join(root, 'repo');
  const stateFile = path.join(root, 'state');
  const startsFile = path.join(root, 'starts');
  let server;
  try {
    fs.mkdirSync(repoDir);
    execFileSync('git', ['init', '-q', repoDir]);
    execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'upgrade-test@example.invalid']);
    execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'Upgrade Test']);
    fs.writeFileSync(path.join(repoDir, 'release.txt'), 'old');
    execFileSync('git', ['-C', repoDir, 'add', '.']);
    execFileSync('git', ['-C', repoDir, 'commit', '-qm', 'old']);
    const oldCommit = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    fs.writeFileSync(stateFile, oldCommit);
    fs.writeFileSync(startsFile, '0');
    server = http.createServer((req, res) => {
      if (fs.readFileSync(stateFile, 'utf8').trim() === 'down') return res.writeHead(503).end();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(req.url === '/healthz' ? { ok: true } : {
        compatible: true, commit: oldCommit, appVersion: 'test', schemaVersion: '019',
      }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const q = (value) => `'${value.replaceAll("'", "'\\''")}'`;
    Object.assign(CONFIG, {
      root: repoDir, dataDir: path.join(root, 'missing-data'), backupDir: path.join(root, 'backups'),
      pidFile: path.join(root, 'pid'), versionUrl: `http://127.0.0.1:${address.port}/api/version`,
      healthUrl: `http://127.0.0.1:${address.port}/healthz`, timeoutMs: 50,
      stopCmd: `printf down > ${q(stateFile)}`,
      startCmd: `n=$(cat ${q(startsFile)}); n=$((n + 1)); printf %s "$n" > ${q(startsFile)}; printf %s ${q(oldCommit)} > ${q(stateFile)}`,
    });

    await assert.rejects(apply({ command: 'apply', to: oldCommit, mode: 'local', yes: true, noFetch: true }), /PGlite data directory missing/);
    assert.equal(fs.readFileSync(startsFile, 'utf8'), '1');
    assert.equal(fs.existsSync(path.join(CONFIG.backupDir, '.upgrade.lock')), false);
    assert.match(fs.readFileSync(path.join(CONFIG.backupDir, 'upgrade-audit.jsonl'), 'utf8'), /"action":"apply.failed"/);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    Object.assign(CONFIG, original);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('upgrade: failed rollback health check is audited and releases its lock', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-rollback-failure-'));
  const original = { ...CONFIG };
  const repoDir = path.join(root, 'repo');
  const dataDir = path.join(root, 'data');
  const backupDir = path.join(root, 'backup', 'pglite');
  const stateFile = path.join(root, 'state');
  let server;
  try {
    fs.mkdirSync(repoDir);
    execFileSync('git', ['init', '-q', repoDir]);
    execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'upgrade-test@example.invalid']);
    execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'Upgrade Test']);
    fs.writeFileSync(path.join(repoDir, 'release.txt'), 'old');
    execFileSync('git', ['-C', repoDir, 'add', '.']);
    execFileSync('git', ['-C', repoDir, 'commit', '-qm', 'old']);
    const oldCommit = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    fs.mkdirSync(backupDir, { recursive: true });
    fs.writeFileSync(path.join(backupDir, 'data'), 'verified');
    fs.mkdirSync(dataDir);
    fs.writeFileSync(path.join(dataDir, 'data'), 'corrupt');
    const manifest = { kind: 'pglite', copy: backupDir, hash: hashDir(backupDir), fromCommit: oldCommit, files: 1 };
    fs.writeFileSync(stateFile, oldCommit);
    server = http.createServer((req, res) => {
      if (fs.readFileSync(stateFile, 'utf8').trim() === 'down') return res.writeHead(503).end();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(req.url === '/healthz' ? { ok: true } : {
        compatible: true, commit: 'wrong-after-rollback', appVersion: 'test', schemaVersion: '019',
      }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const q = (value) => `'${value.replaceAll("'", "'\\''")}'`;
    Object.assign(CONFIG, {
      root: repoDir, dataDir, backupDir: path.join(root, 'backups'), pidFile: path.join(root, 'pid'),
      versionUrl: `http://127.0.0.1:${address.port}/api/version`, healthUrl: `http://127.0.0.1:${address.port}/healthz`,
      timeoutMs: 50, stopCmd: `printf down > ${q(stateFile)}`,
      startCmd: `printf wrong-after-rollback > ${q(stateFile)}`,
    });

    await assert.rejects(rollback({ mode: 'local', manifest, yes: true, automatic: true }), /Healthcheck failed/);
    assert.equal(fs.readFileSync(path.join(dataDir, 'data'), 'utf8'), 'verified');
    assert.equal(fs.existsSync(path.join(CONFIG.backupDir, '.upgrade.lock')), false);
    assert.match(fs.readFileSync(path.join(CONFIG.backupDir, 'upgrade-audit.jsonl'), 'utf8'), /"action":"rollback.failed"/);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    Object.assign(CONFIG, original);
    fs.rmSync(root, { recursive: true, force: true });
  }
});
