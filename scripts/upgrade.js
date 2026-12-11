#!/usr/bin/env node
'use strict';

/**
 * Host-side upgrade orchestrator.
 *
 * This script is intentionally NOT called from the web process. It runs on the
 * host with the privileges needed to stop/start the app and copy the database.
 *
 * Safety order is fixed:
 *   preflight -> stop app (PGlite) -> verified backup -> checkout/build ->
 *   start + migrations -> health/version check -> success or rollback.
 *
 * Usage:
 *   node scripts/upgrade.js check [--mode local|podman]
 *   node scripts/upgrade.js backup [--mode local|podman] [--output <file>]
 *   node scripts/upgrade.js apply --to <git-ref> [--mode local|podman] --yes
 *   node scripts/upgrade.js rollback --backup <manifest.json> --yes
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_HEALTH_URL = 'http://127.0.0.1:3000/healthz';
const DEFAULT_VERSION_URL = 'http://127.0.0.1:3000/api/version';

function envPath(name, fallback) {
  const value = process.env[name];
  return value ? path.resolve(value) : fallback;
}

const CONFIG = {
  root: envPath('MYTODOS_ROOT', ROOT),
  backupDir: envPath('MYTODOS_BACKUP_DIR', path.join(ROOT, 'backups')),
  dataDir: envPath('MYTODOS_DATA_DIR', path.join(ROOT, 'data', 'pg-dev')),
  pidFile: process.env.MYTODOS_PID_FILE || '/tmp/mytodos-server.pid',
  logFile: process.env.MYTODOS_SERVER_LOG || '/tmp/mytodos-server.log',
  healthUrl: process.env.MYTODOS_HEALTH_URL || DEFAULT_HEALTH_URL,
  versionUrl: process.env.MYTODOS_VERSION_URL || DEFAULT_VERSION_URL,
  startCmd: process.env.MYTODOS_START_CMD || null,
  stopCmd: process.env.MYTODOS_STOP_CMD || null,
  composeCmd: (process.env.MYTODOS_COMPOSE_CMD || 'podman compose').split(/\s+/).filter(Boolean),
  composeAppService: process.env.MYTODOS_COMPOSE_APP_SERVICE || 'app',
  composeProject: process.env.MYTODOS_COMPOSE_PROJECT || null,
  composeFile: process.env.MYTODOS_COMPOSE_FILE
    ? path.resolve(process.env.MYTODOS_COMPOSE_FILE)
    : null,
  timeoutMs: Number(process.env.MYTODOS_UPGRADE_TIMEOUT_MS || 90_000),
};

function nowIso() {
  return new Date().toISOString();
}

function stamp() {
  return nowIso().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
}

function log(message) {
  console.log(`[upgrade] ${message}`);
}

function fail(message) {
  const err = new Error(message);
  err.upgradeFailure = true;
  throw err;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseArgs(argv) {
  const first = argv[0] || 'help';
  const command = first === '--help' || first === '-h' ? 'help' : first;
  const opts = { command, mode: process.env.MYTODOS_UPGRADE_MODE || 'local' };
  for (let i = command === 'help' && first !== 'help' ? 0 : 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--mode') opts.mode = argv[++i];
    else if (arg === '--to') opts.to = argv[++i];
    else if (arg === '--backup') opts.backup = argv[++i];
    else if (arg === '--output') opts.output = argv[++i];
    else if (arg === '--no-fetch') opts.noFetch = true;
    else if (arg === '--install') opts.install = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--yes') opts.yes = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else fail(`Unknown option: ${arg}`);
  }
  if (!['check', 'backup', 'apply', 'rollback', 'help'].includes(command)) {
    fail(`Unknown command: ${command}`);
  }
  if (!['local', 'podman'].includes(opts.mode)) fail(`Unknown mode: ${opts.mode}`);
  return opts;
}

function help() {
  console.log(`myTODOs host upgrade

Commands:
  check                         Show version, health and available backups
  backup [--output <file>]      Create a verified backup (and optionally export it)
  apply --to <git-ref> --yes    Backup, update code, migrate, healthcheck
  rollback --backup <manifest> --yes
                                Restore a backup and the previous release

Options:
  --mode local|podman           Deployment mode (default: local)
  --no-fetch                    Do not run git fetch before checkout
  --install                     Run npm ci after checkout (local mode)
  --dry-run                     Print the plan without changing anything
  --yes                         Required for apply/rollback

Environment:
  MYTODOS_ROOT, MYTODOS_BACKUP_DIR, MYTODOS_DATA_DIR, MYTODOS_PID_FILE,
  MYTODOS_HEALTH_URL, MYTODOS_VERSION_URL, MYTODOS_START_CMD,
  MYTODOS_STOP_CMD, MYTODOS_COMPOSE_CMD, MYTODOS_COMPOSE_APP_SERVICE,
  MYTODOS_UPGRADE_TIMEOUT_MS
`);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

function sha256File(file) {
  // Stream in chunks so large PostgreSQL dumps do not sit in memory.
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytes;
    while ((bytes = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytes));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function readFileHead(file, maxBytes = 64 * 1024) {
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(maxBytes);
  try {
    const bytes = fs.readSync(fd, buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytes).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function listFiles(dir) {
  const out = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

/** Hash a directory tree including relative paths, sizes and contents. */
function hashDir(dir) {
  const hash = crypto.createHash('sha256');
  for (const file of listFiles(dir)) {
    const rel = path.relative(dir, file);
    const stat = fs.statSync(file);
    hash.update(rel);
    hash.update(String(stat.size));
    hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex');
}

function verifyDirCopy(source, copy) {
  if (!fs.existsSync(copy)) fail(`Backup copy missing: ${copy}`);
  const sourceFiles = listFiles(source);
  const copyFiles = listFiles(copy);
  if (sourceFiles.length !== copyFiles.length) fail('Backup verification failed: file count differs');
  const sourceHash = hashDir(source);
  const copyHash = hashDir(copy);
  if (sourceHash !== copyHash) fail('Backup verification failed: directory hash differs');
  return { hash: copyHash, files: copyFiles.length };
}

function composeArgs(extra = []) {
  const args = [...CONFIG.composeCmd.slice(1)];
  if (CONFIG.composeProject) args.push('-p', CONFIG.composeProject);
  if (CONFIG.composeFile) args.push('-f', CONFIG.composeFile);
  args.push(...extra);
  return args;
}

function run(command, args, opts = {}) {
  const result = spawnSync(command, args, {
    cwd: opts.cwd || CONFIG.root,
    env: { ...process.env, ...(opts.env || {}) },
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    input: opts.input,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    fail(`${command} ${args.join(' ')} failed with exit code ${result.status}${detail ? `: ${detail}` : ''}`);
  }
  return result;
}

function git(args, opts = {}) {
  return run('git', args, opts).stdout.trim();
}

function currentCommit() {
  try {
    return git(['rev-parse', 'HEAD']);
  } catch {
    return null;
  }
}

function assertCleanWorktree() {
  const dirty = git(['status', '--porcelain']);
  if (dirty) fail(`Worktree is not clean:\n${dirty}\nCommit or stash changes before upgrading.`);
}

function resolveCommit(ref) {
  return git(['rev-parse', '--verify', `${ref}^{commit}`]);
}

function readPid() {
  try {
    return Number(fs.readFileSync(CONFIG.pidFile, 'utf8').trim()) || null;
  } catch {
    return null;
  }
}

function isOurServer(pid) {
  try {
    const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    return cmdline.includes('server/index.js') && cmdline.includes(CONFIG.root);
  } catch {
    return false;
  }
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Finds live server processes for this checkout when the PID file is stale. */
function findServerPids() {
  const pids = [];
  let entries = [];
  try { entries = fs.readdirSync('/proc'); } catch { return pids; }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    if (pid === process.pid) continue;
    if (!isRunning(pid)) continue;
    if (isOurServer(pid)) pids.push(pid);
  }
  return pids;
}

async function waitForDown(timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await getVersionSafe())) return;
    await sleep(250);
  }
  fail('The app still answers after the stop command');
}

async function stopLocal() {
  if (CONFIG.stopCmd) {
    run('/bin/sh', ['-c', CONFIG.stopCmd]);
    await waitForDown();
    return true;
  }
  let pid = readPid();
  if (!pid || !isRunning(pid) || !isOurServer(pid)) {
    const found = findServerPids();
    if (found.length > 1) fail(`Multiple myTODOs server processes found (${found.join(', ')}); refusing to stop`);
    pid = found[0] || null;
  }
  if (!pid) return false;
  process.kill(pid, 'SIGTERM');
  for (let i = 0; i < 40; i++) {
    if (!isRunning(pid)) {
      fs.rmSync(CONFIG.pidFile, { force: true });
      await waitForDown();
      return true;
    }
    await sleep(250);
  }
  fail(`Server PID ${pid} did not stop`);
}

async function startLocal() {
  if (CONFIG.startCmd) {
    run('/bin/sh', ['-c', CONFIG.startCmd]);
    return;
  }
  const logFd = fs.openSync(CONFIG.logFile, 'a');
  const child = spawn(path.join(CONFIG.root, 'start-server.sh'), [], {
    cwd: CONFIG.root,
    detached: true,
    stdio: ['ignore', logFd, logFd],
    env: process.env,
  });
  child.unref();
  fs.writeFileSync(CONFIG.pidFile, String(child.pid));
  log(`started local server PID ${child.pid}`);
}

function httpJson(url, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        try { resolve(JSON.parse(body)); } catch { reject(new Error('Invalid JSON')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

async function waitForHealth({ requireVersion = true, expectedCommit = null, minSchema = null } = {}) {
  const deadline = Date.now() + CONFIG.timeoutMs;
  let lastError = null;
  let commitWarningShown = false;
  while (Date.now() < deadline) {
    try {
      const health = await httpJson(CONFIG.healthUrl);
      if (health && health.ok) {
        if (!requireVersion) return health;
        const version = await httpJson(CONFIG.versionUrl);
        if (!version || version.compatible !== true) {
          lastError = new Error(`version not compatible: ${JSON.stringify(version)}`);
        } else if (minSchema && Number(version.schemaVersion) < Number(minSchema)) {
          lastError = new Error(`schema went backwards: ${version.schemaVersion} < ${minSchema}`);
        } else if (expectedCommit && version.commit) {
          const expectedShort = String(expectedCommit).slice(0, 12);
          if (!String(version.commit).startsWith(expectedShort) && !String(expectedCommit).startsWith(String(version.commit))) {
            lastError = new Error(`running commit ${version.commit} does not match target ${expectedShort}`);
          } else {
            return version;
          }
        } else {
          if (expectedCommit && !version.commit && !commitWarningShown) {
            log('warning: /api/version has no commit; skipping commit check');
            commitWarningShown = true;
          }
          return version;
        }
      }
    } catch (err) {
      lastError = err;
    }
    await sleep(1000);
  }
  fail(`Healthcheck failed after ${CONFIG.timeoutMs}ms: ${lastError ? lastError.message : 'unknown error'}`);
}

async function getVersionSafe() {
  try {
    return await httpJson(CONFIG.versionUrl);
  } catch {
    return null;
  }
}

function backupManifestPath(backupDir) {
  return path.join(backupDir, 'manifest.json');
}

function makeBackupDir(version) {
  ensureDir(CONFIG.backupDir);
  const name = `mytodos-${stamp()}${version && version.appVersion ? `-v${version.appVersion}` : ''}`;
  const dir = path.join(CONFIG.backupDir, name);
  ensureDir(dir);
  return dir;
}

async function exportBackup(backup, output) {
  let target = path.resolve(output);
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    const name = backup.manifest.kind === 'pglite'
      ? `mytodos-${stamp()}-pglite.tar.gz`
      : `mytodos-${stamp()}-postgres.sql`;
    target = path.join(target, name);
  }
  if (backup.manifest.kind === 'pglite' && !/\.(tar\.gz|tgz)$/i.test(target)) {
    target += '.tar.gz';
  }
  if (backup.manifest.kind === 'postgres' && !/\.(sql|sql\.gz)$/i.test(target)) {
    target += '.sql';
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });

  if (backup.manifest.kind === 'pglite') {
    run('tar', ['-czf', target, '-C', backup.dir, '.']);
  } else if (target.toLowerCase().endsWith('.gz')) {
    const { pipeline } = require('stream/promises');
    const { createGzip } = require('zlib');
    await pipeline(
      fs.createReadStream(backup.manifest.file),
      createGzip(),
      fs.createWriteStream(target)
    );
  } else {
    fs.copyFileSync(backup.manifest.file, target);
  }

  if (!fs.existsSync(target) || fs.statSync(target).size === 0) {
    fail(`Backup export failed: ${target}`);
  }
  return { path: target, bytes: fs.statSync(target).size, hash: sha256File(target) };
}

function verifySqlDump(file) {
  if (!fs.existsSync(file)) fail(`SQL dump missing: ${file}`);
  const size = fs.statSync(file).size;
  if (size < 100) fail('SQL dump verification failed: file too small');
  if (!readFileHead(file).includes('PostgreSQL database dump')) {
    fail('SQL dump verification failed: missing pg_dump header');
  }
  return { hash: sha256File(file), bytes: size };
}

async function backupLocal(version, { restart = true } = {}) {
  const pid = readPid();
  const pidRunning = !!pid && isRunning(pid) && isOurServer(pid);
  const live = await getVersionSafe();
  const found = findServerPids();
  if (live && !pidRunning && !found.length && !CONFIG.stopCmd) {
    fail('The app is answering but no local server process was found; stop it explicitly before a PGlite backup');
  }
  const wasRunning = pidRunning || found.length > 0 || !!live;
  if (wasRunning) await stopLocal();
  if (live) await waitForDown();
  try {
    if (!fs.existsSync(CONFIG.dataDir)) fail(`PGlite data directory missing: ${CONFIG.dataDir}`);
    const dir = makeBackupDir(version);
    const copy = path.join(dir, 'pglite');
    log(`copying PGlite data to ${copy}`);
    fs.cpSync(CONFIG.dataDir, copy, { recursive: true, dereference: false });
    const verified = verifyDirCopy(CONFIG.dataDir, copy);
    const manifest = {
      kind: 'pglite',
      createdAt: nowIso(),
      source: CONFIG.dataDir,
      copy,
      fromCommit: currentCommit(),
      fromAppVersion: version ? version.appVersion : null,
      fromSchemaVersion: version ? version.schemaVersion : null,
      hash: verified.hash,
      files: verified.files,
    };
    writeJson(backupManifestPath(dir), manifest);
    log(`backup verified: ${dir}`);
    return { dir, manifest };
  } finally {
    if (wasRunning && restart) await startLocal();
  }
}

async function backupPodman(version) {
  ensureDir(CONFIG.backupDir);
  const dir = makeBackupDir(version);
  const file = path.join(dir, 'database.sql');
  log('dumping PostgreSQL database');
  const outFd = fs.openSync(file, 'w');
  let result;
  try {
    result = spawnSync(
      CONFIG.composeCmd[0],
      composeArgs(['exec', '-T', 'db', 'sh', '-c', 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"']),
      { cwd: CONFIG.root, encoding: 'utf8', stdio: ['ignore', outFd, 'pipe'] }
    );
  } finally {
    fs.closeSync(outFd);
  }
  if (result.error) throw result.error;
  if (result.status !== 0) fail(`pg_dump failed: ${result.stderr || result.status}`);
  const verified = verifySqlDump(file);
  const manifest = {
    kind: 'postgres',
    createdAt: nowIso(),
    file,
    fromCommit: currentCommit(),
    fromAppVersion: version ? version.appVersion : null,
    fromSchemaVersion: version ? version.schemaVersion : null,
    hash: verified.hash,
    bytes: verified.bytes,
  };
  writeJson(backupManifestPath(dir), manifest);
  log(`backup verified: ${dir}`);
  return { dir, manifest };
}

async function createBackup({ mode, version, restart = true }) {
  return mode === 'podman'
    ? backupPodman(version)
    : backupLocal(version, { restart });
}

function verifyBackup(manifest) {
  if (manifest.kind === 'pglite') {
    if (!fs.existsSync(manifest.copy)) fail(`Backup copy missing: ${manifest.copy}`);
    const hash = hashDir(manifest.copy);
    if (hash !== manifest.hash) fail('Backup verification failed: directory hash differs');
    return { hash, files: listFiles(manifest.copy).length };
  }
  if (manifest.kind === 'postgres') {
    return verifySqlDump(manifest.file);
  }
  fail(`Unknown backup kind: ${manifest.kind}`);
}

async function restoreLocal(manifest) {
  await stopLocal();
  const failed = `${CONFIG.dataDir}.failed-${stamp()}`;
  if (fs.existsSync(CONFIG.dataDir)) {
    log(`moving current data aside: ${failed}`);
    fs.renameSync(CONFIG.dataDir, failed);
  }
  fs.cpSync(manifest.copy, CONFIG.dataDir, { recursive: true, dereference: false });
  log(`restored PGlite data from ${manifest.copy}`);
}

async function restorePodman(manifest) {
  log('stopping app and restoring PostgreSQL database');
  run(CONFIG.composeCmd[0], composeArgs(['stop', CONFIG.composeAppService]));
  run(CONFIG.composeCmd[0], composeArgs(['up', '-d', 'db']));
  // A dump contains CREATE TABLE statements. Restoring into the already
  // migrated database would fail; recreate it first and make psql strict.
  run(
    CONFIG.composeCmd[0],
    composeArgs(['exec', '-T', 'db', 'sh', '-c',
      'dropdb --if-exists --force -U "$POSTGRES_USER" "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'])
  );
  const inFd = fs.openSync(manifest.file, 'r');
  let result;
  try {
    result = spawnSync(
      CONFIG.composeCmd[0],
      composeArgs(['exec', '-T', 'db', 'sh', '-c',
        'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"']),
      { cwd: CONFIG.root, encoding: 'utf8', stdio: [inFd, 'pipe', 'pipe'] }
    );
  } finally {
    fs.closeSync(inFd);
  }
  if (result.error) throw result.error;
  if (result.status !== 0) fail(`psql restore failed: ${result.stderr || result.status}`);
}

function checkout(commit) {
  log(`checking out ${commit}`);
  git(['checkout', '--detach', commit]);
}

async function startPodman() {
  log(`building and starting Compose service ${CONFIG.composeAppService}`);
  // podman-compose can reuse a stale image even after `up --build`; force a
  // clean build and recreate the app container so the checked-out code wins.
  run(CONFIG.composeCmd[0], composeArgs(['build', '--no-cache', CONFIG.composeAppService]));
  run(CONFIG.composeCmd[0], composeArgs(['up', '-d', '--force-recreate', '--no-deps', CONFIG.composeAppService]));
}

function lockPath() {
  ensureDir(CONFIG.backupDir);
  return path.join(CONFIG.backupDir, '.upgrade.lock');
}

function acquireLock() {
  const file = lockPath();
  try {
    fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
    return () => fs.rmSync(file, { force: true });
  } catch {
    const pid = Number(fs.readFileSync(file, 'utf8').trim());
    if (pid && !isRunning(pid)) {
      fs.rmSync(file, { force: true });
      return acquireLock();
    }
    fail(`Another upgrade is running (lock ${file}, PID ${pid || '?'})`);
  }
}

function audit(entry) {
  ensureDir(CONFIG.backupDir);
  fs.appendFileSync(
    path.join(CONFIG.backupDir, 'upgrade-audit.jsonl'),
    JSON.stringify({ at: nowIso(), ...entry }) + '\n'
  );
}

async function apply(opts) {
  if (!opts.yes) fail('Refusing to upgrade without --yes');
  if (!opts.to) fail('apply requires --to <git-ref>');
  assertCleanWorktree();
  if (!opts.noFetch) git(['fetch', '--tags', '--prune']);
  const target = resolveCommit(opts.to);
  const fromCommit = currentCommit();
  const version = await getVersionSafe();
  log(`upgrade ${fromCommit || '?'} -> ${target} (${opts.mode})`);
  if (opts.dryRun) {
    log('dry run: no changes made');
    return;
  }

  const release = acquireLock();
  let backup = null;
  try {
    audit({ action: 'apply.start', mode: opts.mode, fromCommit, toCommit: target });
    if (opts.mode === 'local') {
      await stopLocal();
      backup = await backupLocal(version, { restart: false });
    } else {
      backup = await backupPodman(version);
    }
    verifyBackup(backup.manifest);
    backup.manifest.toCommit = target;
    backup.manifest.install = !!opts.install;
    writeJson(backupManifestPath(backup.dir), backup.manifest);
    checkout(target);
    if (opts.mode === 'local' && opts.install) {
      log('installing dependencies');
      run('npm', ['ci']);
    }
    if (opts.mode === 'local') await startLocal();
    else await startPodman();
    const after = await waitForHealth({
      expectedCommit: target,
      minSchema: version ? version.schemaVersion : null,
    });
    audit({ action: 'apply.success', mode: opts.mode, fromCommit, toCommit: target, backup: backup.dir, version: after });
    log(`upgrade succeeded: ${after.appVersion} schema ${after.schemaVersion}`);
  } catch (err) {
    audit({ action: 'apply.failed', mode: opts.mode, fromCommit, toCommit: target, backup: backup && backup.dir, error: err.message });
    if (backup) {
      log(`upgrade failed, rolling back: ${err.message}`);
      await rollback({ mode: opts.mode, manifest: backup.manifest, yes: true, automatic: true, lockHeld: true });
    } else if (opts.mode === 'local') {
      // The failure happened before a backup existed. Only start a server when
      // the old one is really gone; otherwise we would create a port conflict.
      const live = await getVersionSafe();
      if (!live) {
        try { await startLocal(); } catch (restartErr) { log(`restart after failure also failed: ${restartErr.message}`); }
      } else {
        log('old server is still answering; not starting a duplicate');
      }
    }
    throw err;
  } finally {
    release();
  }
}

async function rollback({ mode, manifest, yes, automatic = false, lockHeld = false }) {
  if (!yes) fail('Refusing to roll back without --yes');
  if (!manifest) fail('rollback requires --backup <manifest.json>');
  if (typeof manifest === 'string') manifest = readJson(manifest);
  verifyBackup(manifest);
  const release = lockHeld ? () => {} : acquireLock();
  try {
    audit({ action: 'rollback.start', mode, fromCommit: currentCommit(), toCommit: manifest.fromCommit, automatic });
    if (mode === 'local') await restoreLocal(manifest);
    else await restorePodman(manifest);
    if (manifest.fromCommit) checkout(manifest.fromCommit);
    if (mode === 'local' && manifest.install) {
      log('restoring dependencies for the previous release');
      run('npm', ['ci']);
    }
    if (mode === 'local') await startLocal();
    else await startPodman();
    const after = await waitForHealth({
      expectedCommit: manifest.fromCommit,
      minSchema: manifest.fromSchemaVersion,
    });
    audit({ action: 'rollback.success', mode, toCommit: manifest.fromCommit, version: after, automatic });
    log(`rollback succeeded: ${after.appVersion} schema ${after.schemaVersion}`);
  } catch (err) {
    audit({ action: 'rollback.failed', mode, error: err.message, automatic });
    throw err;
  } finally {
    release();
  }
}

async function check(opts) {
  const version = await getVersionSafe();
  const backups = fs.existsSync(CONFIG.backupDir)
    ? fs.readdirSync(CONFIG.backupDir).filter((name) => fs.existsSync(path.join(CONFIG.backupDir, name, 'manifest.json')))
    : [];
  console.log(JSON.stringify({
    mode: opts.mode,
    root: CONFIG.root,
    commit: currentCommit(),
    version,
    backupDir: CONFIG.backupDir,
    backups: backups.sort().slice(-10),
  }, null, 2));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || opts.command === 'help') return help();
  if (opts.command === 'check') return check(opts);
  if (opts.command === 'backup') {
    if (opts.dryRun) return log('dry run: backup not created');
    const version = await getVersionSafe();
    const backup = await createBackup({ mode: opts.mode, version });
    if (opts.output) {
      const exported = await exportBackup(backup, opts.output);
      backup.manifest.exported = exported;
    }
    console.log(JSON.stringify(backup.manifest, null, 2));
    return;
  }
  if (opts.command === 'apply') return apply(opts);
  if (opts.command === 'rollback') {
    return rollback({ mode: opts.mode, manifest: opts.backup, yes: opts.yes });
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`[upgrade] ERROR: ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  CONFIG,
  parseArgs,
  hashDir,
  verifyDirCopy,
  verifySqlDump,
  verifyBackup,
  exportBackup,
  makeBackupDir,
  findServerPids,
  composeArgs,
  audit,
  acquireLock,
  backupLocal,
  restoreLocal,
};
