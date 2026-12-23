'use strict';

/** Server entrypoint integration coverage for bootstrap and graceful shutdown. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

async function unusedPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function launchServer({ port, dataDir, password }) {
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      DATABASE_URL: '',
      PGLITE_DIR: dataDir,
      HOST: '127.0.0.1',
      PORT: String(port),
      BOOTSTRAP_USER: 'startup-admin',
      BOOTSTRAP_PASSWORD: password,
      BOOTSTRAP_DISPLAY_NAME: 'Startup Admin',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
  return { child, output: () => output };
}

async function waitForServer(processInfo, url) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (processInfo.child.exitCode !== null) {
      throw new Error(`Server exited before becoming ready:\n${processInfo.output()}`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return response;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not become ready:\n${processInfo.output()}`);
}

async function login(url, password) {
  return fetch(`${url}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'startup-admin', password }),
  });
}

async function stopServer(child) {
  if (child.exitCode !== null) return child.exitCode;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server did not exit after SIGTERM')), 10_000);
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    child.kill('SIGTERM');
  });
}

test('server entrypoint bootstraps once, serves requests, and shuts down cleanly', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-startup-'));
  const port = await unusedPort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let running;

  t.after(async () => {
    if (running?.child.exitCode === null) {
      try { await stopServer(running.child); } catch { running.child.kill('SIGKILL'); }
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  running = launchServer({ port, dataDir, password: 'original-bootstrap-password' });
  const version = await waitForServer(running, `${baseUrl}/api/version`);
  assert.equal(version.status, 200);
  assert.equal((await login(baseUrl, 'original-bootstrap-password')).status, 200);
  assert.match(running.output(), /Bootstrap user "startup-admin" created/);
  assert.equal(await stopServer(running.child), 0);
  assert.match(running.output(), /Shutting down/);

  running = launchServer({ port, dataDir, password: 'replacement-bootstrap-password' });
  await waitForServer(running, `${baseUrl}/api/version`);
  assert.equal(await login(baseUrl, 'original-bootstrap-password').then((response) => response.status), 200);
  assert.equal(await login(baseUrl, 'replacement-bootstrap-password').then((response) => response.status), 401);
  assert.doesNotMatch(running.output(), /Bootstrap user "startup-admin" created/);
  assert.equal(await stopServer(running.child), 0);
  assert.match(running.output(), /Shutting down/);
});
