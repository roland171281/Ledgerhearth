'use strict';

/** Upgrade helper: backup creation/verification and local/Podman restore. */

const shared = require('./shared');
const service = require('./service');
const { CONFIG, ROOT, envPath, nowIso, stamp, log, fail, sleep, ensureDir, readJson, writeJson, sha256File, readFileHead, listFiles, hashDir, verifyDirCopy, fs, os, path, crypto, http, spawn, spawnSync } = shared;
const { composeArgs, run, git, currentCommit, assertCleanWorktree, resolveCommit, readPid, isOurServer, isRunning, findServerPids, waitForDown, stopLocal, startLocal, httpJson, waitForHealth, getVersionSafe } = service;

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
    const verified = verifySqlDump(manifest.file);
    if (verified.hash !== manifest.hash) fail('Backup verification failed: SQL dump hash differs');
    if (verified.bytes !== manifest.bytes) fail('Backup verification failed: SQL dump size differs');
    return verified;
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
  verifyBackup(manifest);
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

module.exports = {
  backupManifestPath, makeBackupDir, exportBackup, verifySqlDump, backupLocal, backupPodman, createBackup, verifyBackup, restoreLocal, restorePodman
};
