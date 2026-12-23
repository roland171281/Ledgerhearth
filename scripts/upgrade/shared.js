'use strict';

/** Upgrade helper: configuration, CLI parsing, file/hash utilities and process helpers. */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { getEnv } = require('../../server/config/env');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_HEALTH_URL = 'http://127.0.0.1:3000/healthz';
const DEFAULT_VERSION_URL = 'http://127.0.0.1:3000/api/version';

function envPath(name, fallback) {
  const value = getEnv(name);
  return value ? path.resolve(value) : fallback;
}

const CONFIG = {
  root: envPath('MYTODOS_ROOT', ROOT),
  backupDir: envPath('MYTODOS_BACKUP_DIR', path.join(ROOT, 'backups')),
  dataDir: envPath('MYTODOS_DATA_DIR', path.join(ROOT, 'data', 'pg-dev')),
  pidFile: getEnv('MYTODOS_PID_FILE') || '/tmp/mytodos-server.pid',
  logFile: getEnv('MYTODOS_SERVER_LOG') || '/tmp/mytodos-server.log',
  healthUrl: getEnv('MYTODOS_HEALTH_URL') || DEFAULT_HEALTH_URL,
  versionUrl: getEnv('MYTODOS_VERSION_URL') || DEFAULT_VERSION_URL,
  startCmd: getEnv('MYTODOS_START_CMD') || null,
  stopCmd: getEnv('MYTODOS_STOP_CMD') || null,
  composeCmd: (getEnv('MYTODOS_COMPOSE_CMD') || 'podman compose').split(/\s+/).filter(Boolean),
  composeAppService: getEnv('MYTODOS_COMPOSE_APP_SERVICE') || 'app',
  composeProject: getEnv('MYTODOS_COMPOSE_PROJECT') || null,
  composeFile: getEnv('MYTODOS_COMPOSE_FILE')
    ? path.resolve(getEnv('MYTODOS_COMPOSE_FILE'))
    : null,
  timeoutMs: Number(getEnv('MYTODOS_UPGRADE_TIMEOUT_MS') || 90_000),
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
  const opts = { command, mode: getEnv('MYTODOS_UPGRADE_MODE') || 'local' };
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
  console.log(`Ledgerhearth host upgrade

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
  LEDGERHEARTH_ROOT, LEDGERHEARTH_BACKUP_DIR, LEDGERHEARTH_DATA_DIR,
  LEDGERHEARTH_PID_FILE, LEDGERHEARTH_SERVER_LOG, LEDGERHEARTH_HEALTH_URL,
  LEDGERHEARTH_VERSION_URL, LEDGERHEARTH_START_CMD, LEDGERHEARTH_STOP_CMD,
  LEDGERHEARTH_COMPOSE_CMD, LEDGERHEARTH_COMPOSE_PROJECT,
  LEDGERHEARTH_COMPOSE_FILE, LEDGERHEARTH_COMPOSE_APP_SERVICE,
  LEDGERHEARTH_UPGRADE_TIMEOUT_MS, LEDGERHEARTH_UPGRADE_MODE
  (matching MYTODOS_* names remain supported)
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

module.exports = {
  envPath, nowIso, stamp, log, fail, sleep, parseArgs, help, ensureDir, readJson, writeJson, sha256File, readFileHead, listFiles, hashDir, verifyDirCopy, fs, os, path, crypto, http, ROOT, DEFAULT_HEALTH_URL, DEFAULT_VERSION_URL, CONFIG, spawn, spawnSync
};
