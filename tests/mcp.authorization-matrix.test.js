'use strict';

/** MCP metadata projection tests for actor and resource boundary cases. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

const MCP_SCRIPT = path.join(__dirname, '..', 'mcp-server.js');

test('MCP stdio matrix: detached task owner sees task without hidden project metadata', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = createCookieClient(srv.baseUrl);
  assert.equal((await owner('POST', '/api/auth/setup', { username: 'owner', password: 'secret' })).status, 201);
  await srv.store.createUser({ username: 'task-owner', password: 'secret' });
  const project = (await owner('POST', '/api/projects', { name: 'Hidden project marker' })).data;
  const taskOwner = (await srv.db.query('SELECT id FROM users WHERE username = $1', ['task-owner'])).rows[0];
  assert.equal((await owner('POST', `/api/projects/${project.id}/members`, {
    username: 'task-owner', role: 'viewer',
  })).status, 201);
  const task = (await owner('POST', '/api/tasks', {
    title: 'Visible detached task', note: '<p>detached owner marker</p>', projectId: project.id,
  })).data;
  assert.equal((await owner('PATCH', `/api/tasks/${task.id}`, { ownerId: taskOwner.id })).status, 200);
  const actor = createCookieClient(srv.baseUrl);
  assert.equal((await actor('POST', '/api/auth/login', { username: 'task-owner', password: 'secret' })).status, 200);
  const token = await actor('POST', '/api/auth/tokens', { label: 'Detached task owner' });
  assert.equal(token.status, 201);
  const mcp = startMcpClient({ apiUrl: srv.baseUrl, apiToken: token.data.token });
  t.after(() => mcp.close());
  await mcp.call('initialize', { protocolVersion: '2024-11-05' });

  const before = JSON.parse((await mcp.callTool('get_task', { id: task.id })).content[0].text);
  assert.equal(before.projectId, project.id);
  await srv.db.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, taskOwner.id]);
  const after = JSON.parse((await mcp.callTool('get_task', { id: task.id })).content[0].text);
  assert.equal(after.id, task.id);
  assert.equal(after.title, 'Visible detached task');
  assert.equal(after.projectId, null);
  assert.doesNotMatch(JSON.stringify(after), /Hidden project marker/);
  assert.match((await mcp.callTool('list_tasks')).content[0].text, /Visible detached task/);
});

function startMcpClient({ apiUrl, apiToken }) {
  const child = spawn(process.execPath, [MCP_SCRIPT], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', MYTODOS_API_URL: apiUrl, MYTODOS_API_TOKEN: apiToken },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buffer = '';
  let nextId = 1;
  const pending = new Map();
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.on('error', failPending);
  child.on('exit', (code) => failPending(new Error(`MCP process exited with ${code}`)));
  child.stdin.on('error', failPending);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      const waiter = pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id);
      clearTimeout(waiter.timer);
      if (message.error) waiter.reject(new Error(message.error.message));
      else waiter.resolve(message.result);
    }
  });
  function call(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP call timed out: ${method}`));
      }, 5000);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }
  function failPending(error) {
    for (const waiter of pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    pending.clear();
  }
  return {
    call,
    callTool: (name, args = {}) => call('tools/call', { name, arguments: args }),
    close: async () => {
      child.stdin.end();
      let timer;
      await Promise.race([exited, new Promise((resolve) => {
        timer = setTimeout(() => { child.kill(); resolve(); }, 1000);
      })]);
      clearTimeout(timer);
    },
  };
}
