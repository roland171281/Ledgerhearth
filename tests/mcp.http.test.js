'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createLoggedInClient, createCookieClient } = require('./helpers/test-server');

async function setupUser(srv, username) {
  const { client, login } = await createLoggedInClient(srv, {
    username, password: 'geheim', displayName: username,
  });
  assert.equal(login.status, 200);
  const tok = await client('POST', '/api/auth/tokens', { label: `MCP ${username}` });
  assert.equal(tok.status, 201);
  return { client, token: tok.data.token, tokenId: tok.data.id };
}

async function rpc(srv, token, body, headers = {}) {
  const res = await fetch(srv.baseUrl + '/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: res.status, headers: res.headers, text, json };
}

async function callTool(srv, token, name, args = {}) {
  const res = await rpc(srv, token, {
    jsonrpc: '2.0', id: 99, method: 'tools/call',
    params: { name, arguments: args },
  });
  assert.equal(res.status, 200);
  assert.ok(res.json && res.json.result, `tool ${name} must return a result`);
  return res.json.result;
}

async function waitForTokenUse(db, tokenId) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const result = await db.query('SELECT last_used_at FROM api_tokens WHERE id = $1', [tokenId]);
    if (result.rows[0]?.last_used_at) return result.rows[0].last_used_at;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return null;
}

test('MCP HTTP: handshake, tools, per-user isolation and comment editing', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const alice = await setupUser(srv, 'alice');
  const bob = await setupUser(srv, 'bob');

  // Bearer token required; cookies are not accepted for /mcp.
  const noAuth = await fetch(srv.baseUrl + '/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(noAuth.status, 401);
  assert.equal((await noAuth.json()).code, 'AUTH_REQUIRED');

  // A valid web session cookie must not authenticate /mcp.
  const login = await fetch(srv.baseUrl + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'geheim' }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie()[0].split(';')[0];
  const cookieMcp = await fetch(srv.baseUrl + '/mcp', {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'tools/list' }),
  });
  assert.equal(cookieMcp.status, 401);
  assert.equal((await cookieMcp.json()).code, 'AUTH_REQUIRED');

  const init = await rpc(srv, alice.token, {
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    },
  });
  assert.equal(init.status, 200);
  assert.equal(init.json.result.serverInfo.name, 'ledgerhearth');

  const listed = await rpc(srv, alice.token, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(listed.status, 200);
  const names = listed.json.result.tools.map((x) => x.name);
  assert.equal(names.length, 49);
  assert.ok(names.includes('update_comment'));
  assert.ok(names.includes('get_today'));
  assert.ok(names.includes('get_page'));
  assert.ok(names.includes('update_page'));

  // Concurrent writes in two users must stay isolated.
  const [aCreate, bCreate] = await Promise.all([
    callTool(srv, alice.token, 'create_task', { title: 'Alice HTTP task', list: 'inbox' }),
    callTool(srv, bob.token, 'create_task', { title: 'Bob HTTP task', list: 'inbox' }),
  ]);
  assert.match(aCreate.content[0].text, /Alice HTTP task/);
  assert.match(bCreate.content[0].text, /Bob HTTP task/);

  const aliceState = await alice.client('GET', '/api/state');
  const bobState = await bob.client('GET', '/api/state');
  assert.ok(aliceState.data.tasks.some((x) => x.title === 'Alice HTTP task'));
  assert.ok(!aliceState.data.tasks.some((x) => x.title === 'Bob HTTP task'));
  assert.ok(bobState.data.tasks.some((x) => x.title === 'Bob HTTP task'));
  assert.ok(!bobState.data.tasks.some((x) => x.title === 'Alice HTTP task'));

  const aliceList = await callTool(srv, alice.token, 'list_tasks', {});
  assert.match(aliceList.content[0].text, /Alice HTTP task/);
  assert.doesNotMatch(aliceList.content[0].text, /Bob HTTP task/);

  // Comment edit through the remote MCP tool.
  const task = await alice.client('POST', '/api/tasks', { title: 'Comment target', list: 'inbox' });
  const comment = await alice.client('POST', `/api/tasks/${task.data.id}/comments`, { text: 'Alt' });
  const edited = await callTool(srv, alice.token, 'update_comment', { id: comment.data.id, text: 'Neu' });
  assert.match(edited.content[0].text, /Neu/);
  const saved = await alice.client('GET', `/api/tasks/${task.data.id}`);
  assert.equal(saved.data.comments[0].text, 'Neu');

  const today = await callTool(srv, alice.token, 'get_today');
  const todayData = JSON.parse(today.content[0].text);
  assert.match(todayData.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Array.isArray(todayData.overdue));

  // Streamable HTTP GET is not used by the stateless POST endpoint.
  const getRes = await fetch(srv.baseUrl + '/mcp', {
    headers: { Authorization: `Bearer ${alice.token}` },
  });
  assert.equal(getRes.status, 405);

  // Revocation takes effect immediately.
  await alice.client('DELETE', `/api/auth/tokens/${alice.tokenId}`);
  const revoked = await rpc(srv, alice.token, { jsonrpc: '2.0', id: 3, method: 'tools/list' });
  assert.equal(revoked.status, 401);
});

test('MCP HTTP matrix: forced password change blocks tool dispatch without domain writes', async () => {
  const srv = await startTestServer();
  try {
    const user = await srv.store.createUser({
      username: 'forced-password', password: 'temporary', mustChangePassword: true,
    });
    const token = await srv.store.createApiToken(user.id, 'forced-password');
    const deniedTitle = 'Must not create through forced-password MCP';
    const response = await rpc(srv, token.token, {
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'create_task', arguments: { title: deniedTitle, list: 'inbox' } },
    });
    assert.equal(response.status, 403);
    assert.equal(response.json.code, 'PASSWORD_CHANGE_REQUIRED');
    const tasks = await srv.db.query('SELECT COUNT(*)::int AS count FROM tasks WHERE title = $1', [deniedTitle]);
    assert.equal(Number(tasks.rows[0].count), 0);
  } finally {
    await srv.close();
  }
});

test('MCP HTTP matrix: administrator cannot read another user private project data', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const admin = createCookieClient(srv.baseUrl);
  assert.equal((await admin('POST', '/api/auth/setup', {
    username: 'mcp-admin', password: 'secret',
  })).status, 201);
  const adminToken = await admin('POST', '/api/auth/tokens', { label: 'MCP admin' });
  assert.equal(adminToken.status, 201);

  const owner = await setupUser(srv, 'mcp-owner');
  const project = await owner.client('POST', '/api/projects', { name: 'Private MCP project' });
  assert.equal(project.status, 201);
  const page = await owner.client('POST', `/api/projects/${project.data.id}/pages`, {
    title: 'Private MCP page', markdown: 'Private page body',
  });
  assert.equal(page.status, 201);
  const task = await owner.client('POST', '/api/tasks', {
    title: 'Private MCP task', list: 'inbox', projectId: project.data.id,
  });
  assert.equal(task.status, 201);

  const ownerProjects = await callTool(srv, owner.token, 'list_projects');
  assert.match(ownerProjects.content[0].text, /Private MCP project/);
  const ownerPage = await callTool(srv, owner.token, 'get_page', { id: page.data.id });
  assert.match(ownerPage.content[0].text, /Private MCP page/);
  const ownerTask = await callTool(srv, owner.token, 'get_task', { id: task.data.id });
  assert.match(ownerTask.content[0].text, /Private MCP task/);

  const hiddenProjects = await callTool(srv, adminToken.data.token, 'list_projects');
  assert.doesNotMatch(hiddenProjects.content[0].text, /Private MCP project/);
  const hiddenTasks = await callTool(srv, adminToken.data.token, 'list_tasks');
  assert.doesNotMatch(hiddenTasks.content[0].text, /Private MCP task/);
  for (const result of [
    await callTool(srv, adminToken.data.token, 'get_project', { project_id: project.data.id }),
    await callTool(srv, adminToken.data.token, 'list_pages', { project_id: project.data.id }),
    await callTool(srv, adminToken.data.token, 'get_page', { id: page.data.id }),
    await callTool(srv, adminToken.data.token, 'get_task', { id: task.data.id }),
  ]) {
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /^Fehler: /);
    assert.doesNotMatch(result.content[0].text, /Private MCP (project|page|task)/);
  }
});

test('MCP HTTP matrix: denied bearer calls update token telemetry without domain writes', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const admin = createCookieClient(srv.baseUrl);
  assert.equal((await admin('POST', '/api/auth/setup', {
    username: 'telemetry-admin', password: 'secret',
  })).status, 201);
  const token = await admin('POST', '/api/auth/tokens', { label: 'Denied MCP call' });
  assert.equal(token.status, 201);

  const { client: owner } = await createLoggedInClient(srv, {
    username: 'telemetry-owner', password: 'secret', displayName: 'Owner',
  });
  const project = await owner('POST', '/api/projects', {
    name: 'Private telemetry project', description: 'Original description',
  });
  assert.equal(project.status, 201);
  const before = await srv.db.query('SELECT last_used_at FROM api_tokens WHERE id = $1', [token.data.id]);
  assert.equal(before.rows[0].last_used_at, null);

  const denied = await callTool(srv, token.data.token, 'update_project', {
    project_id: project.data.id, description: 'Unauthorized description',
  });
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /^Fehler: /);
  assert.ok(await waitForTokenUse(srv.db, token.data.id));
  const saved = await srv.db.query('SELECT description FROM projects WHERE id = $1', [project.data.id]);
  assert.equal(saved.rows[0].description, 'Original description');
});

test('MCP HTTP matrix: current page redaction keeps hidden links on unchanged save', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = await setupUser(srv, 'page-link-owner');
  const editor = await setupUser(srv, 'page-link-editor');
  const sourceProject = await owner.client('POST', '/api/projects', { name: 'Source' });
  const privateProject = await owner.client('POST', '/api/projects', { name: 'Private' });
  await owner.client('POST', `/api/projects/${sourceProject.data.id}/members`, {
    username: 'page-link-editor', role: 'editor',
  });
  const target = await owner.client('POST', `/api/projects/${privateProject.data.id}/pages`, { title: 'Secret' });
  const source = await owner.client('POST', `/api/projects/${sourceProject.data.id}/pages`, {
    title: 'Source page', content: `<a href="#page-${target.data.id}" data-page-id="${target.data.id}">label</a>`,
  });

  const read = await callTool(srv, editor.token, 'get_page', { id: source.data.id, format: 'json' });
  const page = JSON.parse(read.content[0].text);
  assert.match(page.content, /label/);
  assert.doesNotMatch(JSON.stringify(page), new RegExp(target.data.id));
  assert.equal(typeof page.preservationToken, 'string');
  const saved = await callTool(srv, editor.token, 'update_page', {
    id: source.data.id, expected_revision: page.revision, content: page.content,
  });
  assert.notEqual(saved.isError, true);
  const persisted = await srv.db.query('SELECT content FROM project_pages WHERE id = $1', [source.data.id]);
  assert.match(persisted.rows[0].content, new RegExp(target.data.id));
});
