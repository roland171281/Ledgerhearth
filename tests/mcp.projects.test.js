'use strict';

/** MCP project/page tool tests. */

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


test('MCP stdio: pages carry tables through create_page, get_page, update_page and append_to_page', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const alice = createCookieClient(srv.baseUrl);
  assert.equal((await alice('POST', '/api/auth/setup', { username: 'alice', password: 'secret' })).status, 201);
  const tokRes = await alice('POST', '/api/auth/tokens', { label: 'MCP-Tabellen' });
  assert.equal(tokRes.status, 201);
  const project = (await alice('POST', '/api/projects', { name: 'Tabellenprojekt' })).data;

  const mcp = startMcpClient({ apiUrl: srv.baseUrl, apiToken: tokRes.data.token });
  t.after(() => mcp.close());
  await mcp.call('initialize', { protocolVersion: '2024-11-05' });

  const created = await mcp.callTool('create_page', {
    project_id: project.id,
    title: 'Messwerte',
    markdown: '| Größe | Wert |\n| :--- | ---: |\n| Länge | $l$ |\n| Breite | 2 |\n\n: Messwerte',
  });
  assert.notEqual(created.isError, true);
  const pageId = created.content[0].text.match(/\[([^\]]+)\]/)[1];
  assert.match(created.content[0].text, /format=blocks/);

  const md = (await mcp.callTool('get_page', { id: pageId })).content[0].text;
  assert.match(md, /\| Größe \| Wert \|/);
  assert.match(md, /\| ---: \|/);
  assert.match(md, /: Messwerte/);
  const html = (await mcp.callTool('get_page', { id: pageId, format: 'html' })).content[0].text;
  assert.match(html, /<table[\s>]/);
  assert.match(html, /<caption>Messwerte<\/caption>/);
  const json1 = JSON.parse((await mcp.callTool('get_page', { id: pageId, format: 'json' })).content[0].text);
  assert.equal(json1.doc.blocks[0].type, 'table');
  assert.equal(json1.doc.blocks[0].caption, 'Messwerte');
  assert.deepEqual(json1.doc.blocks[0].align, ['left', 'right']);
  assert.equal(json1.doc.blocks[0].rows[1][1].content[0].tex, 'l');

  const updated = await mcp.callTool('update_page', {
    id: pageId,
    markdown: '| A | B |\n| --- | --- |\n| 1 | 2 |',
    expected_revision: 1,
  });
  assert.notEqual(updated.isError, true);
  assert.match(updated.content[0].text, /revision=2/);
  const json2 = JSON.parse((await mcp.callTool('get_page', { id: pageId, format: 'json' })).content[0].text);
  assert.equal(json2.doc.blocks[0].type, 'table');
  assert.equal(json2.doc.blocks[0].rows.length, 2);

  const appended = await mcp.callTool('append_to_page', {
    id: pageId,
    markdown: '| X | Y |\n| --- | --- |\n| 3 | 4 |\n\n: Anhang',
  });
  assert.notEqual(appended.isError, true);
  assert.match(appended.content[0].text, /revision=3/);
  const json3 = JSON.parse((await mcp.callTool('get_page', { id: pageId, format: 'json' })).content[0].text);
  const last = json3.doc.blocks[json3.doc.blocks.length - 1];
  assert.equal(last.type, 'table');
  assert.equal(last.caption, 'Anhang');
});

test('MCP stdio: complete project area (CRUD, transitions, journal, members, pages)', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const alice = createCookieClient(srv.baseUrl);
  assert.equal((await alice('POST', '/api/auth/setup', { username: 'alice', password: 'secret' })).status, 201);
  await srv.store.createUser({ username: 'bob', password: 'geheim', displayName: 'Bob' });
  const tokRes = await alice('POST', '/api/auth/tokens', { label: 'MCP-Projekt' });
  assert.equal(tokRes.status, 201);

  const mcp = startMcpClient({ apiUrl: srv.baseUrl, apiToken: tokRes.data.token });
  t.after(() => mcp.close());

  // 1. Create project with all metadata.
  const created = await mcp.callTool('create_project', {
    name: 'Femfat Demo',
    description: '<p>Demo-Projekt <b>für Dummies</b></p>',
    color: '#1e88e5',
    icon: '🔧',
  });
  assert.notEqual(created.isError, true);
  assert.match(created.content[0].text, /Angelegt:/);
  assert.match(created.content[0].text, /role=owner/);
  const pid = created.content[0].text.match(/\[([^\]]+)\]/)[1];

  // 2. Read back + update name/description.
  const got = await mcp.callTool('get_project', { project_id: pid });
  assert.match(got.content[0].text, /Femfat Demo/);
  assert.match(got.content[0].text, /Demo-Projekt für Dummies/);
  assert.match(got.content[0].text, /Rolle: owner/);

  const updated = await mcp.callTool('update_project', {
    project_id: pid,
    description: '<p>Neue <em>Beschreibung</em></p>',
  });
  assert.notEqual(updated.isError, true, 'update isError: ' + JSON.stringify(updated));
  assert.match(updated.content[0].text, /Aktualisiert:/, 'update text: ' + updated.content[0].text);
  const got2 = await mcp.callTool('get_project', { project_id: pid });
  assert.match(got2.content[0].text, /Neue Beschreibung/);

  // 3. History shows create + update.
  const hist = await mcp.callTool('get_project_history', { project_id: pid });
  assert.notEqual(hist.isError, true);
  assert.match(hist.content[0].text, /create/);
  assert.match(hist.content[0].text, /description/);

  // 4. Project journal comments.
  const c1 = await mcp.callTool('add_project_comment', { project_id: pid, text: 'Erste Notiz' });
  assert.match(c1.content[0].text, /Kommentar angelegt:/);
  const cid = c1.content[0].text.match(/\[([^\]]+)\]/)[1];
  await mcp.callTool('update_project_comment', { comment_id: cid, text: 'Notiz neu' });
  const state = await alice('GET', '/api/state');
  const pj = state.data.projects.find((p) => p.id === pid);
  assert.equal(pj.comments.find((c) => c.id === cid).text, 'Notiz neu');
  const del = await mcp.callTool('delete_project_comment', { comment_id: cid });
  assert.notEqual(del.isError, true);

  // 5. Pages: create two, reorder, then delete one.
  const p1 = await mcp.callTool('create_page', {
    project_id: pid,
    title: 'Start',
    markdown: '$$E = mc^2$$\n\nErste Seite.',
  });
  const p1id = p1.content[0].text.match(/\[([^\]]+)\]/)[1];
  const p2 = await mcp.callTool('create_page', { project_id: pid, title: 'Zweite' });
  const p2id = p2.content[0].text.match(/\[([^\]]+)\]/)[1];
  const reordered = await mcp.callTool('reorder_pages', { project_id: pid, ids: [p2id, p1id] });
  assert.match(reordered.content[0].text, /neu sortiert/);
  const pages = await alice('GET', `/api/projects/${pid}/pages`);
  assert.deepEqual(pages.data.pages.map((p) => p.id), [p2id, p1id]);
  const deleted = await mcp.callTool('delete_page', { id: p2id });
  assert.notEqual(deleted.isError, true);
  const pagesAfter = await alice('GET', `/api/projects/${pid}/pages`);
  assert.deepEqual(pagesAfter.data.pages.map((p) => p.id), [p1id]);

  // 6. Members: share with bob, list, change role, remove.
  const bobId = (await srv.store.getUserByUsername('bob')).id;
  const added = await mcp.callTool('add_project_member', { project_id: pid, username: 'bob', role: 'viewer' });
  assert.match(added.content[0].text, /Bob/);
  const members = await mcp.callTool('list_project_members', { project_id: pid });
  assert.match(members.content[0].text, /Bob/);
  const candidates = await mcp.callTool('list_share_candidates', { project_id: pid });
  assert.notEqual(candidates.isError, true);
  assert.doesNotMatch(candidates.content[0].text, /bob/);
  const roleChanged = await mcp.callTool('update_project_member', {
    project_id: pid, user_id: bobId, role: 'editor',
  });
  assert.match(roleChanged.content[0].text, /→ editor/);
  const removed = await mcp.callTool('remove_project_member', { project_id: pid, user_id: bobId });
  assert.notEqual(removed.isError, true);
  const membersAfter = await mcp.callTool('list_project_members', { project_id: pid });
  assert.doesNotMatch(membersAfter.content[0].text, /Bob/);

  // 7. Transitions: complete is blocked by an open task, then unblocked.
  await alice('POST', '/api/tasks', { title: 'Offen', projectId: pid });
  const blocked = await mcp.callTool('complete_project', { project_id: pid });
  assert.equal(blocked.isError, true);
  assert.match(blocked.content[0].text, /offene Aufgaben/);
  const open = await alice('GET', '/api/state');
  const openTask = open.data.tasks.find((x) => x.projectId === pid && !x.done);
  await alice('PATCH', `/api/tasks/${openTask.id}`, { done: true, list: 'done' });
  const completed = await mcp.callTool('complete_project', { project_id: pid });
  assert.match(completed.content[0].text, /Abgeschlossen:/);
  const reopened = await mcp.callTool('reopen_project', { project_id: pid });
  assert.match(reopened.content[0].text, /Wieder geöffnet:/);
  const archived = await mcp.callTool('archive_project', { project_id: pid });
  assert.match(archived.content[0].text, /Archiviert:/);

  // 8. list_projects still lists it.
  const list = await mcp.callTool('list_projects');
  assert.match(list.content[0].text, /Femfat Demo/);

  // 9. Delete.
  const deletedProject = await mcp.callTool('delete_project', { project_id: pid });
  assert.match(deletedProject.content[0].text, /Projekt gelöscht:/);
  const listAfter = await mcp.callTool('list_projects');
  assert.doesNotMatch(listAfter.content[0].text, /Femfat Demo/);
});

test('MCP stdio: internal task/project links roundtrip and update backlinks', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = createCookieClient(srv.baseUrl);
  assert.equal((await alice('POST', '/api/auth/setup', { username: 'alice', password: 'secret' })).status, 201);
  const token = await alice('POST', '/api/auth/tokens', { label: 'MCP-Links' });
  const task = (await alice('POST', '/api/tasks', { title: 'MCP Ziel' })).data;
  const project = (await alice('POST', '/api/projects', { name: 'MCP Links' })).data;
  const mcp = startMcpClient({ apiUrl: srv.baseUrl, apiToken: token.data.token });
  t.after(() => mcp.close());
  await mcp.call('initialize', { protocolVersion: '2024-11-05' });

  const markdown = `[Aufgabe](#task-${task.id}) [Projekt](#project-${project.id})`;
  const created = await mcp.callTool('create_page', {
    project_id: project.id,
    title: 'Linkseite',
    markdown,
  });
  assert.notEqual(created.isError, true);
  const pageId = created.content[0].text.match(/\[([^\]]+)\]/)[1];
  const html = (await mcp.callTool('get_page', { id: pageId, format: 'html' })).content[0].text;
  assert.match(html, new RegExp(`data-task-id="${task.id}"`));
  assert.match(html, new RegExp(`data-project-id="${project.id}"`));
  const md = (await mcp.callTool('get_page', { id: pageId })).content[0].text;
  assert.ok(md.includes(`[Aufgabe](#task-${task.id})`));
  const backlinks = await alice('GET', `/api/links/backlinks?toType=task&toId=${task.id}`);
  assert.equal(backlinks.data.links.length, 1);
  assert.equal(backlinks.data.links[0].source.id, pageId);

  const updated = await mcp.callTool('update_page', { id: pageId, markdown: 'Ohne Links', expected_revision: 1 });
  assert.notEqual(updated.isError, true);
  const after = await alice('GET', `/api/links/backlinks?toType=task&toId=${task.id}`);
  assert.equal(after.data.links.length, 0);
});

test('MCP stdio matrix: administrator cannot read another user private project data', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const admin = createCookieClient(srv.baseUrl);
  assert.equal((await admin('POST', '/api/auth/setup', {
    username: 'stdio-admin', password: 'secret',
  })).status, 201);
  const adminToken = await admin('POST', '/api/auth/tokens', { label: 'MCP stdio admin' });
  assert.equal(adminToken.status, 201);

  await srv.store.createUser({ username: 'stdio-owner', password: 'secret' });
  const owner = createCookieClient(srv.baseUrl);
  assert.equal((await owner('POST', '/api/auth/login', {
    username: 'stdio-owner', password: 'secret',
  })).status, 200);
  const ownerToken = await owner('POST', '/api/auth/tokens', { label: 'MCP stdio owner' });
  assert.equal(ownerToken.status, 201);

  const project = await owner('POST', '/api/projects', { name: 'Private stdio project' });
  const page = await owner('POST', `/api/projects/${project.data.id}/pages`, {
    title: 'Private stdio page', markdown: 'Private body',
  });
  const task = await owner('POST', '/api/tasks', {
    title: 'Private stdio task', list: 'inbox', projectId: project.data.id,
  });
  assert.deepEqual([project.status, page.status, task.status], [201, 201, 201]);

  const ownerMcp = startMcpClient({ apiUrl: srv.baseUrl, apiToken: ownerToken.data.token });
  const adminMcp = startMcpClient({ apiUrl: srv.baseUrl, apiToken: adminToken.data.token });
  t.after(() => Promise.all([ownerMcp.close(), adminMcp.close()]));
  await Promise.all([
    ownerMcp.call('initialize', { protocolVersion: '2024-11-05' }),
    adminMcp.call('initialize', { protocolVersion: '2024-11-05' }),
  ]);

  const visibleProject = await ownerMcp.callTool('list_projects');
  const visiblePage = await ownerMcp.callTool('get_page', { id: page.data.id });
  const visibleTask = await ownerMcp.callTool('get_task', { id: task.data.id });
  assert.match(visibleProject.content[0].text, /Private stdio project/);
  assert.match(visiblePage.content[0].text, /Private stdio page/);
  assert.match(visibleTask.content[0].text, /Private stdio task/);

  const hiddenProject = await adminMcp.callTool('list_projects');
  const hiddenTask = await adminMcp.callTool('list_tasks');
  assert.doesNotMatch(hiddenProject.content[0].text, /Private stdio project/);
  assert.doesNotMatch(hiddenTask.content[0].text, /Private stdio task/);
  for (const result of [
    await adminMcp.callTool('get_project', { project_id: project.data.id }),
    await adminMcp.callTool('list_pages', { project_id: project.data.id }),
    await adminMcp.callTool('get_page', { id: page.data.id }),
    await adminMcp.callTool('get_task', { id: task.data.id }),
  ]) {
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /^Fehler: /);
    assert.doesNotMatch(result.content[0].text, /Private stdio (project|page|task)/);
  }
});

test('MCP stdio matrix: editor can update description but not owner project fields', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = createCookieClient(srv.baseUrl);
  assert.equal((await owner('POST', '/api/auth/setup', { username: 'page-owner', password: 'secret' })).status, 201);
  await srv.store.createUser({ username: 'page-editor', password: 'secret' });
  const project = await owner('POST', '/api/projects', { name: 'Owner project', description: 'Original' });
  assert.equal((await owner('POST', `/api/projects/${project.data.id}/members`, {
    username: 'page-editor', role: 'editor',
  })).status, 201);
  const editor = createCookieClient(srv.baseUrl);
  assert.equal((await editor('POST', '/api/auth/login', { username: 'page-editor', password: 'secret' })).status, 200);
  const token = await editor('POST', '/api/auth/tokens', { label: 'MCP editor' });
  const mcp = startMcpClient({ apiUrl: srv.baseUrl, apiToken: token.data.token });
  t.after(() => mcp.close());
  await mcp.call('initialize', { protocolVersion: '2024-11-05' });

  const description = await mcp.callTool('update_project', {
    project_id: project.data.id, description: 'Editor description',
  });
  assert.notEqual(description.isError, true);
  const mixed = await mcp.callTool('update_project', {
    project_id: project.data.id, name: 'Denied rename', description: 'Must not persist',
  });
  assert.equal(mixed.isError, true);
  assert.match(mixed.content[0].text, /^Fehler: /);
  const persisted = await owner('GET', `/api/projects/${project.data.id}`);
  assert.deepEqual([persisted.data.name, persisted.data.description], ['Owner project', 'Editor description']);
});
