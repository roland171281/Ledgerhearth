'use strict';

/** Upgrade helper: local/Podman service lifecycle, git and HTTP/health helpers. */

const shared = require('./shared');
const { CONFIG, envPath, nowIso, stamp, log, fail, sleep, parseArgs, help, ensureDir, readJson, writeJson, sha256File, readFileHead, listFiles, hashDir, verifyDirCopy, fs, os, path, crypto, http, spawn, spawnSync } = shared;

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
    if (found.length > 1) fail(`Multiple Ledgerhearth server processes found (${found.join(', ')}); refusing to stop`);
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

module.exports = {
  composeArgs, run, git, currentCommit, assertCleanWorktree, resolveCommit, readPid, isOurServer, isRunning, findServerPids, waitForDown, stopLocal, startLocal, httpJson, waitForHealth, getVersionSafe
};
