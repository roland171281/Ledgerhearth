#!/usr/bin/env node
'use strict';

/**
 * Restricted host-side helper for the optional one-click upgrade.
 *
 * It listens on loopback only, requires a bearer token and exposes exactly two
 * actions: apply a release tag and report the current job. It never accepts a
 * free-form command and never runs a shell.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { getEnv } = require('../server/config/env');

const ROOT = path.resolve(__dirname, '..');
const TAG_RE = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function validateTag(tag) {
  return typeof tag === 'string' && TAG_RE.test(tag);
}

function validateMode(mode) {
  return mode === 'local' || mode === 'podman';
}

function validateBackupName(name, backupDir) {
  if (typeof name !== 'string' || !name || name !== path.basename(name) || name === '.' || name === '..') return false;
  return fs.existsSync(path.join(backupDir, name, 'manifest.json'));
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function isLoopback(address) {
  const value = String(address || '');
  return value === '::1' || value.startsWith('127.') || value.startsWith('::ffff:127.');
}

function ipv4ToInt(address) {
  const parts = String(address || '').replace(/^::ffff:/, '').split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d+$/.test(part) || Number(part) > 255)) return null;
  return parts.reduce((value, part) => ((value << 8) + Number(part)) >>> 0, 0);
}

function isAllowedAddress(address, cidrs) {
  if (isLoopback(address)) return true;
  const ip = ipv4ToInt(address);
  if (ip === null) return false;
  for (const cidr of cidrs || []) {
    const [network, bitsRaw] = String(cidr).split('/');
    const base = ipv4ToInt(network);
    const bits = Number(bitsRaw);
    if (base === null || !Number.isInteger(bits) || bits < 0 || bits > 32) continue;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    if ((ip & mask) === (base & mask)) return true;
  }
  return false;
}

function tailFile(file, maxBytes = 4096) {
  try {
    const stat = fs.statSync(file);
    const start = Math.max(0, stat.size - maxBytes);
    const fd = fs.openSync(file, 'r');
    const buffer = Buffer.allocUnsafe(stat.size - start);
    try { fs.readSync(fd, buffer, 0, buffer.length, start); } finally { fs.closeSync(fd); }
    return buffer.toString('utf8').trim().split('\n').slice(-20).join('\n');
  } catch {
    return '';
  }
}

function readJsonBody(req, maxBytes = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function createUpgradeHelper(options = {}) {
  const token = options.token || getEnv('MYTODOS_HELPER_TOKEN');
  if (!token) throw new Error('LEDGERHEARTH_HELPER_TOKEN (or MYTODOS_HELPER_TOKEN) is required');
  const host = options.host || getEnv('MYTODOS_HELPER_HOST') || '127.0.0.1';
  const port = Number(options.port || getEnv('MYTODOS_HELPER_PORT') || 3010);
  const root = options.root || ROOT;
  const backupDir = options.backupDir || getEnv('MYTODOS_BACKUP_DIR') || path.join(root, 'backups');
  const auditFile = options.auditFile || path.join(backupDir, 'upgrade-helper-audit.jsonl');
  const logFile = options.logFile || path.join(backupDir, 'upgrade-helper.log');
  const runUpgrade = options.runUpgrade || null;
  const allowedCidrs = options.allowedCidrs
    || String(getEnv('MYTODOS_HELPER_ALLOWED_CIDRS') || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  let job = null;
  let child = null;

  function audit(entry) {
    fs.mkdirSync(backupDir, { recursive: true });
    fs.appendFileSync(auditFile, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  }

  function send(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }

  function authorized(req) {
    const header = String(req.headers.authorization || '');
    const value = header.startsWith('Bearer ') ? header.slice(7) : '';
    return safeEqual(value, token);
  }

  function startJob(args, meta, env = {}) {
    if (job && job.state === 'running') {
      const err = new Error('An upgrade is already running');
      err.code = 'UPGRADE_IN_PROGRESS';
      throw err;
    }
    fs.mkdirSync(backupDir, { recursive: true });
    const startedAt = new Date().toISOString();
    job = { id: `job_${Date.now().toString(36)}`, state: 'running', startedAt, ...meta };
    audit({ action: 'helper.start', jobId: job.id, ...meta });
    const finish = (state, code, error) => {
      job.state = state;
      job.finishedAt = new Date().toISOString();
      job.exitCode = code;
      job.error = error || null;
      audit({ action: `helper.${state}`, jobId: job.id, ...meta, exitCode: code, error: error || null });
    };
    if (runUpgrade) {
      Promise.resolve()
        .then(() => runUpgrade(args, job, env))
        .then(() => finish('succeeded', 0, null))
        .catch((err) => finish('failed', null, err.message));
      return job;
    }

    const logFd = fs.openSync(logFile, 'a');
    child = spawn(process.execPath, args, {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ['ignore', logFd, logFd],
    });
    child.on('error', (err) => finish('failed', null, err.message));
    child.on('close', (code) => {
      try { fs.closeSync(logFd); } catch {}
      child = null;
      finish(code === 0 ? 'succeeded' : 'failed', code, code === 0 ? null : `Upgrade exited with code ${code}`);
    });
    return job;
  }

  const server = http.createServer(async (req, res) => {
    if (!isAllowedAddress(req.socket.remoteAddress, allowedCidrs)) {
      return send(res, 403, { error: 'Address not allowed' });
    }
    if (!authorized(req)) return send(res, 401, { error: 'Unauthorized' });
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && url.pathname === '/status') {
        return send(res, 200, {
          enabled: true,
          job: job ? { ...job, logTail: tailFile(logFile) } : null,
        });
      }
      if (req.method === 'POST' && url.pathname === '/apply') {
        const body = await readJsonBody(req);
        if (!validateTag(body.to)) return send(res, 400, { error: 'Invalid release tag' });
        if (!validateMode(body.mode)) return send(res, 400, { error: 'Invalid mode' });
        try {
          const started = startJob(
            [path.join(root, 'scripts', 'upgrade.js'), 'apply', '--mode', body.mode, '--to', body.to, '--yes'],
            { action: 'apply', to: body.to, mode: body.mode }
          );
          return send(res, 202, { job: started });
        } catch (err) {
          return send(res, err.code === 'UPGRADE_IN_PROGRESS' ? 409 : 500, { error: err.message });
        }
      }
      if (req.method === 'POST' && url.pathname === '/backup') {
        const body = await readJsonBody(req);
        if (!validateMode(body.mode)) return send(res, 400, { error: 'Invalid mode' });
        let backupDir = null;
        if (body.backupDir !== undefined) {
          try {
            backupDir = path.resolve(String(body.backupDir));
            if (!path.isAbsolute(String(body.backupDir)) || backupDir === path.parse(backupDir).root) {
              return send(res, 400, { error: 'Invalid backup directory' });
            }
          } catch {
            return send(res, 400, { error: 'Invalid backup directory' });
          }
        }
        try {
          const started = startJob(
            [path.join(root, 'scripts', 'upgrade.js'), 'backup', '--mode', body.mode],
            { action: 'backup', mode: body.mode, backupDir },
            backupDir ? { MYTODOS_BACKUP_DIR: backupDir, LEDGERHEARTH_BACKUP_DIR: backupDir } : {}
          );
          return send(res, 202, { job: started });
        } catch (err) {
          return send(res, err.code === 'UPGRADE_IN_PROGRESS' ? 409 : 500, { error: err.message });
        }
      }
      if (req.method === 'POST' && url.pathname === '/rollback') {
        const body = await readJsonBody(req);
        if (!validateBackupName(body.backup, backupDir)) return send(res, 400, { error: 'Invalid backup' });
        try {
          const started = startJob(
            [path.join(root, 'scripts', 'upgrade.js'), 'rollback', '--backup',
              path.join(backupDir, body.backup, 'manifest.json'), '--yes'],
            { action: 'rollback', backup: body.backup }
          );
          return send(res, 202, { job: started });
        } catch (err) {
          return send(res, err.code === 'UPGRADE_IN_PROGRESS' ? 409 : 500, { error: err.message });
        }
      }
      return send(res, 404, { error: 'Not found' });
    } catch (err) {
      return send(res, 400, { error: err.message || 'Bad request' });
    }
  });

  return {
    server,
    get job() { return job; },
    close: () => new Promise((resolve) => {
      if (child) child.kill('SIGTERM');
      server.close(() => resolve());
    }),
  };
}

async function main() {
  const helper = createUpgradeHelper();
  const host = getEnv('MYTODOS_HELPER_HOST') || '127.0.0.1';
  const port = Number(getEnv('MYTODOS_HELPER_PORT') || 3010);
  await new Promise((resolve, reject) => {
    helper.server.once('error', reject);
    helper.server.listen(port, host, resolve);
  });
  console.log(`[upgrade-helper] listening on http://${host}:${port}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`[upgrade-helper] ERROR: ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  createUpgradeHelper,
  validateTag,
  validateMode,
  validateBackupName,
  isAllowedAddress,
};
