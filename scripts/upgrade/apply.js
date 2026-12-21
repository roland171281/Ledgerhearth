'use strict';

/** Upgrade helper: lock/audit, apply orchestration and rollback. */

const shared = require('./shared');
const service = require('./service');
const backup = require('./backup');
const { CONFIG, ROOT, envPath, nowIso, stamp, log, fail, sleep, ensureDir, readJson, writeJson, sha256File, readFileHead, listFiles, hashDir, verifyDirCopy, fs, os, path, crypto, http, spawn, spawnSync } = shared;
const { composeArgs, run, git, currentCommit, assertCleanWorktree, resolveCommit, readPid, isOurServer, isRunning, findServerPids, waitForDown, stopLocal, startLocal, httpJson, waitForHealth, getVersionSafe } = service;
const { backupManifestPath, makeBackupDir, exportBackup, verifySqlDump, backupLocal, backupPodman, createBackup, verifyBackup, restoreLocal, restorePodman } = backup;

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

module.exports = {
  checkout, startPodman, lockPath, acquireLock, audit, apply, rollback
};
