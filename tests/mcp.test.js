'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

const MCP_SCRIPT = path.join(__dirname, '..', 'mcp-server.js');

/**
 * Spawns mcp-server.js as a real stdio JSON-RPC child process (using the
 * Electron-as-Node runtime so tests work even without `node` on PATH).
 */
function startMcpClient({ apiUrl, apiToken }) {
  const child = spawn(process.execPath, [MCP_SCRIPT], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      MYTODOS_API_URL: apiUrl,
      MYTODOS_API_TOKEN: apiToken,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let buf = '';
  let nextId = 1;
  const pending = new Map();

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      const waiter = pending.get(msg.id);
      if (waiter) {
        pending.delete(msg.id);
        if (msg.error) waiter.reject(new Error(msg.error.message || 'JSON-RPC error'));
        else waiter.resolve(msg.result);
      }
    }
  });

  function call(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  function callTool(name, args = {}) {
    return call('tools/call', { name, arguments: args });
  }

  async function close() {
    child.stdin.end();
    await new Promise((resolve) => {
      child.once('exit', resolve);
      setTimeout(() => { try { child.kill(); } catch {} resolve(); }, 1000);
    });
  }

  return { call, callTool, close };
}

test('MCP stdio: initialize, tools/list, priority sort (P1 before P5), CRUD, work/diary and history/restore', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const alice = createCookieClient(srv.baseUrl);
  assert.equal((await alice('POST', '/api/auth/setup', { username: 'alice', password: 'secret' })).status, 201);
  const tokRes = await alice('POST', '/api/auth/tokens', { label: 'MCP-Test' });
  assert.equal(tokRes.status, 201);

  const mcp = startMcpClient({ apiUrl: srv.baseUrl, apiToken: tokRes.data.token });
  t.after(() => mcp.close());

  const d = new Date();
  const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

  // 1. Handshake & tool discovery.
  const init = await mcp.call('initialize', { protocolVersion: '2024-11-05' });
  assert.equal(init.serverInfo.name, 'mytodos');

  const { tools } = await mcp.call('tools/list');
  assert.equal(tools.length, 23);
  assert.ok(tools.some((x) => x.name === 'get_task_history'));
  assert.ok(tools.some((x) => x.name === 'update_comment'));
  assert.ok(tools.some((x) => x.name === 'get_today'));
  assert.ok(tools.some((x) => x.name === 'restore_task'));

  // 2. Create tasks with P5 (low) first, then P1 (critical), to verify sort order.
  const lowRes = await mcp.callTool('create_task', { title: 'Niedrig P5', list: 'inbox', priority: 5, tags: ['mcp'] });
  const critRes = await mcp.callTool('create_task', { title: 'Kritisch P1', list: 'inbox', priority: 1, tags: ['mcp'] });
  assert.match(lowRes.content[0].text, /Angelegt:/);
  assert.match(critRes.content[0].text, /Angelegt:/);

  const listRes = await mcp.callTool('list_tasks', { list: 'inbox' });
  const listText = listRes.content[0].text;
  const critPos = listText.indexOf('Kritisch P1');
  const lowPos = listText.indexOf('Niedrig P5');
  assert.ok(critPos !== -1 && lowPos !== -1 && critPos < lowPos, 'P1 (critical) must sort ahead of P5 (low)');

  // Extract created task ID for subsequent tool calls.
  const idMatch = critRes.content[0].text.match(/\[([^\]]+)\]/);
  assert.ok(idMatch, 'task ID must appear in create_task output');
  const taskId = idMatch[1];

  // 3. Subtasks, comments, work logs, and diary extras.
  const subAdd = await mcp.callTool('add_subtask', { id: taskId, title: 'Sub A' });
  assert.match(subAdd.content[0].text, /Subtask "Sub A" added/);

  const taskDetail = JSON.parse((await mcp.callTool('get_task', { id: taskId })).content[0].text);
  const subId = taskDetail.subtasks[0].id;
  await mcp.callTool('set_subtask', { id: taskId, subtask_id: subId, done: true });

  await mcp.callTool('start_work', { id: taskId });
  await mcp.callTool('log_work', { id: taskId, date: today, hours: 1.5 });
  await mcp.callTool('add_comment', { id: taskId, text: 'Notiz via MCP' });
  const withComment = JSON.parse((await mcp.callTool('get_task', { id: taskId })).content[0].text);
  const commentId = withComment.comments.find((c) => c.text === 'Notiz via MCP').id;
  await mcp.callTool('update_comment', { id: commentId, text: 'Notiz via MCP neu' });
  const editedComment = JSON.parse((await mcp.callTool('get_task', { id: taskId })).content[0].text);
  assert.equal(editedComment.comments.find((c) => c.id === commentId).text, 'Notiz via MCP neu');
  const todayTool = JSON.parse((await mcp.callTool('get_today')).content[0].text);
  assert.match(todayTool.date, /^\d{4}-\d{2}-\d{2}$/);
  await mcp.callTool('log_extra', { date: today, title: 'Daily Standup', hours: 0.5 });
  await mcp.callTool('set_day_notes', { date: today, html: '<p>Tagesnotiz</p>' });

  const dayText = (await mcp.callTool('get_day', { date: today })).content[0].text;
  assert.match(dayText, /Daily Standup/);
  assert.match(dayText, /Tagesnotiz/);
  assert.match(dayText, /Notiz via MCP neu/);

  // 4. Update, history inspection, delete, and restore via MCP.
  await mcp.callTool('update_task', { id: taskId, title: 'Kritisch P1 umbenannt' });
  const histText = (await mcp.callTool('get_task_history', { id: taskId })).content[0].text;
  assert.match(histText, /alice \(mcp\)/);

  await mcp.callTool('delete_task', { id: taskId });
  const afterDel = await mcp.callTool('get_task', { id: taskId });
  assert.equal(afterDel.isError, true);

  const restored = await mcp.callTool('restore_task', { id: taskId });
  assert.match(restored.content[0].text, /Wiederhergestellt:/);
  assert.match(restored.content[0].text, /Kritisch P1 umbenannt/);
});

test('MCP stdio: returns clean tool error when API token is missing or invalid', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const mcpNoToken = startMcpClient({ apiUrl: srv.baseUrl, apiToken: '' });
  t.after(() => mcpNoToken.close());
  await mcpNoToken.call('initialize');

  const res = await mcpNoToken.callTool('list_tasks');
  assert.equal(res.isError, true);
  assert.match(res.content[0].text, /MYTODOS_API_TOKEN/);

  const mcpBadToken = startMcpClient({ apiUrl: srv.baseUrl, apiToken: 'mtd_invalid' });
  t.after(() => mcpBadToken.close());
  await mcpBadToken.call('initialize');

  const resBad = await mcpBadToken.callTool('list_tasks');
  assert.equal(resBad.isError, true);
  assert.match(resBad.content[0].text, /Fehler:/);
});
