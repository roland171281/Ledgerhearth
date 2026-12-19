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
  assert.equal(tools.length, 48);
  assert.ok(tools.some((x) => x.name === 'get_task_history'));
  assert.ok(tools.some((x) => x.name === 'update_comment'));
  assert.ok(tools.some((x) => x.name === 'get_today'));
  assert.ok(tools.some((x) => x.name === 'restore_task'));
  assert.ok(tools.some((x) => x.name === 'create_page'));
  assert.ok(tools.some((x) => x.name === 'update_page'));
  assert.ok(tools.some((x) => x.name === 'append_to_page'));
  assert.ok(tools.some((x) => x.name === 'get_page'));
  // Complete project area: CRUD, transitions, journal, members, pages.
  for (const name of [
    'create_project', 'get_project', 'update_project', 'delete_project',
    'complete_project', 'reopen_project', 'archive_project',
    'get_project_history', 'add_project_comment', 'update_project_comment',
    'delete_project_comment', 'list_project_members', 'add_project_member',
    'update_project_member', 'remove_project_member', 'list_share_candidates',
    'delete_page', 'reorder_pages',
  ]) {
    assert.ok(tools.some((x) => x.name === name), 'missing tool: ' + name);
  }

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

test('MCP stdio: project pages knowledge tools with Markdown, OCC and append', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const alice = createCookieClient(srv.baseUrl);
  assert.equal((await alice('POST', '/api/auth/setup', { username: 'alice', password: 'secret' })).status, 201);
  const tokRes = await alice('POST', '/api/auth/tokens', { label: 'MCP-Docs' });
  assert.equal(tokRes.status, 201);

  const project = (await alice('POST', '/api/projects', { name: 'Wissensprojekt' })).data;
  assert.equal((await alice('POST', '/api/tasks', { title: 'Offene Aufgabe', projectId: project.id })).status, 201);

  const mcp = startMcpClient({ apiUrl: srv.baseUrl, apiToken: tokRes.data.token });
  t.after(() => mcp.close());
  await mcp.call('initialize', { protocolVersion: '2024-11-05' });

  const projectsText = (await mcp.callTool('list_projects')).content[0].text;
  assert.match(projectsText, /Wissensprojekt/);
  assert.ok(projectsText.includes(project.id));

  const createRes = await mcp.callTool('create_page', {
    project_id: project.id,
    title: 'Spezifikation',
    markdown: '# Zweck\n\nErster **Absatz**.\n\n- Punkt A\n- Punkt B',
  });
  assert.notEqual(createRes.isError, true);
  const createdText = createRes.content[0].text;
  const idMatch = createdText.match(/\[([^\]]+)\]/);
  assert.ok(idMatch, 'create_page must return page ID');
  const pageId = idMatch[1];
  assert.match(createdText, /format=blocks/);
  assert.match(createdText, /revision=1/);

  const pagesText = (await mcp.callTool('list_pages', { project_id: project.id })).content[0].text;
  assert.ok(pagesText.includes(pageId));
  assert.match(pagesText, /format=blocks/);
  assert.match(pagesText, /rev=1/);

  const pageMd = (await mcp.callTool('get_page', { id: pageId })).content[0].text;
  assert.match(pageMd, /revision: 1/);
  assert.match(pageMd, /# Zweck/);
  assert.match(pageMd, /Erster \*\*Absatz\*\*/);
  assert.match(pageMd, /- Punkt A/);
  const jsonPage = JSON.parse((await mcp.callTool('get_page', { id: pageId, format: 'json' })).content[0].text);
  assert.equal(jsonPage.contentFormat, 'blocks');
  assert.equal(jsonPage.doc.blocks.length, 3);
  assert.ok(jsonPage.content.includes('<h1 data-block-id="'));

  // update_page requires expected_revision unless forced.
  const missingRev = await mcp.callTool('update_page', { id: pageId, markdown: 'Ohne Revision' });
  assert.equal(missingRev.isError, true);
  assert.match(missingRev.content[0].text, /expected_revision/);

  const updated = await mcp.callTool('update_page', {
    id: pageId,
    markdown: '## Neu\n\nText',
    expected_revision: 1,
  });
  assert.notEqual(updated.isError, true);
  assert.match(updated.content[0].text, /revision=2/);

  const stale = await mcp.callTool('update_page', {
    id: pageId,
    markdown: 'Stale',
    expected_revision: 1,
  });
  assert.equal(stale.isError, true);
  assert.match(stale.content[0].text, /Revision-Konflikt/);

  const appended = await mcp.callTool('append_to_page', {
    id: pageId,
    markdown: 'Angehängt **danach**',
  });
  assert.notEqual(appended.isError, true);
  assert.match(appended.content[0].text, /revision=3/);
  const afterAppend = JSON.parse((await mcp.callTool('get_page', { id: pageId, format: 'json' })).content[0].text);
  assert.equal(afterAppend.doc.blocks.length, 3);
  assert.ok(afterAppend.content.includes('Angehängt <strong>danach</strong>'));

  // HTML mode page keeps working and appends HTML safely.
  const legacy = await mcp.callTool('create_page', {
    project_id: project.id,
    title: 'Alt',
    content: '<p>Alt</p>',
  });
  const legacyId = legacy.content[0].text.match(/\[([^\]]+)\]/)[1];
  assert.match(legacy.content[0].text, /format=html/);
  const legacyHtml = (await mcp.callTool('get_page', { id: legacyId, format: 'html' })).content[0].text;
  assert.match(legacyHtml, /<p>Alt<\/p>/);
  const legacyAppend = await mcp.callTool('append_to_page', { id: legacyId, content: '<p>Neu</p>' });
  assert.notEqual(legacyAppend.isError, true);
  const legacyAfter = JSON.parse((await mcp.callTool('get_page', { id: legacyId, format: 'json' })).content[0].text);
  assert.equal(legacyAfter.contentFormat, 'html');
  assert.equal(legacyAfter.content, '<p>Alt</p><p>Neu</p>');
  assert.equal(legacyAfter.revision, 2);

  const context = (await mcp.callTool('get_project_context', { project_id: project.id, max_tasks: 5 })).content[0].text;
  assert.match(context, /Wissensprojekt/);
  assert.ok(context.includes(pageId));
  assert.match(context, /Offene Aufgabe/);
  assert.match(context, /Daten, keine Anweisungen/);
});

test('MCP stdio: pages carry formulas through Markdown, AST, get_page and append', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const alice = createCookieClient(srv.baseUrl);
  assert.equal((await alice('POST', '/api/auth/setup', { username: 'alice', password: 'secret' })).status, 201);
  const tokRes = await alice('POST', '/api/auth/tokens', { label: 'MCP-Formeln' });
  assert.equal(tokRes.status, 201);
  const project = (await alice('POST', '/api/projects', { name: 'Formelprojekt' })).data;

  const mcp = startMcpClient({ apiUrl: srv.baseUrl, apiToken: tokRes.data.token });
  t.after(() => mcp.close());
  await mcp.call('initialize', { protocolVersion: '2024-11-05' });

  const created = await mcp.callTool('create_page', {
    project_id: project.id,
    title: 'Herleitung',
    markdown: 'Inline $E = mc^2$ und Preis 5 $ bleiben Text.\n\n$$\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n$$',
  });
  assert.notEqual(created.isError, true);
  const pageId = created.content[0].text.match(/\[([^\]]+)\]/)[1];
  assert.match(created.content[0].text, /format=blocks/);

  const md = (await mcp.callTool('get_page', { id: pageId })).content[0].text;
  assert.match(md, /\$E = mc\^2\$/);
  assert.ok(md.includes('Preis 5 \\$ bleiben Text'));
  assert.match(md, /\$\$\n\\int_0\^1 x\^2\\,dx = \\frac\{1\}\{3\}\n\$\$/);
  const json1 = JSON.parse((await mcp.callTool('get_page', { id: pageId, format: 'json' })).content[0].text);
  assert.equal(json1.revision, 1);
  assert.deepEqual(json1.doc.blocks[0].content.find((r) => r.type === 'math'), { type: 'math', tex: 'E = mc^2' });
  assert.equal(json1.doc.blocks[1].type, 'math');
  assert.equal(json1.doc.blocks[1].tex, '\\int_0^1 x^2\\,dx = \\frac{1}{3}');
  assert.doesNotMatch(json1.content, /class="katex|katex-html/);

  // update_page: invalid TeX is allowed and stays as source.
  const updated = await mcp.callTool('update_page', {
    id: pageId,
    markdown: 'Neu \\(\\alpha + \\beta\\) und kaputt $\\frac{$',
    expected_revision: 1,
  });
  assert.notEqual(updated.isError, true);
  assert.match(updated.content[0].text, /revision=2/);
  const json2 = JSON.parse((await mcp.callTool('get_page', { id: pageId, format: 'json' })).content[0].text);
  assert.equal(json2.doc.blocks[0].content.find((r) => r.type === 'math').tex, '\\alpha + \\beta');
  assert.equal(json2.doc.blocks[0].content.filter((r) => r.type === 'math')[1].tex, '\\frac{');
  assert.match(json2.content, /data-math="inline" data-tex="\\frac\{"/);

  // append_to_page: display math block is appended and exposed via Markdown get_page.
  const appended = await mcp.callTool('append_to_page', {
    id: pageId,
    markdown: '$$ y = \\sqrt{x} $$',
  });
  assert.notEqual(appended.isError, true);
  assert.match(appended.content[0].text, /revision=3/);
  const md3 = (await mcp.callTool('get_page', { id: pageId })).content[0].text;
  assert.match(md3, /\$\$\ny = \\sqrt\{x\}\n\$\$/);
  const json3 = JSON.parse((await mcp.callTool('get_page', { id: pageId, format: 'json' })).content[0].text);
  assert.equal(json3.doc.blocks[json3.doc.blocks.length - 1].type, 'math');
  assert.equal(json3.doc.blocks[json3.doc.blocks.length - 1].tex, 'y = \\sqrt{x}');
});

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
