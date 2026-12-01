'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createDatabase } = require('../server/db');
const { createApp } = require('../server/app');
const { migrateJsonToStore } = require('../scripts/migrate-json-to-pg');

async function startTestServer() {
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  await db.initSchema();
  const app = createApp({
    db,
    sessionSecret: 'test-secret-key-123',
    cookieSecure: 'false',
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    db,
    store: app.store,
    close: async () => {
      await app.close();
      await db.close();
    },
  };
}

function createCookieClient(baseUrl) {
  let cookie = '';
  return async function req(method, urlPath, body, extraHeaders = {}) {
    const headers = { ...extraHeaders };
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(baseUrl + urlPath, { method, headers, body: payload });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      cookie = setCookie.split(';')[0];
    }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  };
}

test('Multi-User Auth, Isolation, CRUD, Attachments & History/Restore', async () => {
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    const bob = createCookieClient(srv.baseUrl);

    // 1. Initial session needsSetup=true
    const s0 = await alice('GET', '/api/auth/session');
    assert.equal(s0.status, 200);
    assert.equal(s0.data.authenticated, false);
    assert.equal(s0.data.needsSetup, true);

    // 2. Setup first user (alice)
    const setup = await alice('POST', '/api/auth/setup', { username: 'alice', password: 'secret', displayName: 'Alice' });
    assert.equal(setup.status, 201);
    assert.equal(setup.data.user.username, 'alice');

    // Second setup attempt must fail
    const setup2 = await bob('POST', '/api/auth/setup', { username: 'bob', password: 'secret' });
    assert.equal(setup2.status, 403);

    // Create second user (bob) via store and login
    await srv.store.createUser({ username: 'bob', password: 'bobpassword', displayName: 'Bob' });
    const bobLogin = await bob('POST', '/api/auth/login', { username: 'bob', password: 'bobpassword' });
    assert.equal(bobLogin.status, 200);

    // 3. Alice creates task, updates fields, subtasks, work, tags, attachment
    const tCreate = await alice('POST', '/api/tasks', {
      title: 'Server aufsetzen',
      list: 'inbox',
      priority: 3,
      tags: ['Job', 'Infra'],
    });
    assert.equal(tCreate.status, 201);
    const taskId = tCreate.data.id;

    // Coalescing check: two quick title edits within 45s should coalesce into 1 update revision
    await alice('PATCH', `/api/tasks/${taskId}`, { title: 'Server aufsetzen (Draft)' });
    await alice('PATCH', `/api/tasks/${taskId}`, { title: 'Podman + Postgres aufsetzen' });

    // Non-coalescable list + priority update creates next revision
    await alice('PATCH', `/api/tasks/${taskId}`, { list: 'working', prevList: 'inbox', priority: 9, note: '<p>Hallo Welt</p>' });

    // Subtask + work log
    const sub = await alice('POST', `/api/tasks/${taskId}/subtasks`, { title: 'Containerfile bauen' });
    assert.equal(sub.status, 201);
    await alice('PATCH', `/api/subtasks/${sub.data.id}`, { done: true });
    await alice('PUT', `/api/tasks/${taskId}/work/2026-12-01`, { hours: 1.5 });

    // Attachment upload & user isolation check
    const pngB64 = Buffer.from('fake-png-bytes').toString('base64');
    const att = await alice('POST', '/api/attachments', { mime: 'image/png', base64: pngB64, filename: 'shot.png' });
    assert.equal(att.status, 201);
    const aliceAtt = await alice('GET', att.data.url);
    assert.equal(aliceAtt.status, 200);
    assert.equal(aliceAtt.data.toString(), 'fake-png-bytes');

    // Bob cannot see Alice's task, history, or attachment
    const bobState = await bob('GET', '/api/state');
    assert.equal(bobState.data.tasks.length, 0);
    const bobTask = await bob('GET', `/api/tasks/${taskId}`);
    assert.equal(bobTask.status, 404);
    const bobAtt = await bob('GET', att.data.url);
    assert.equal(bobAtt.status, 404);

    // 4. Inspect Trac-style history
    const histRes = await alice('GET', `/api/tasks/${taskId}/history`);
    assert.equal(histRes.status, 200);
    const history = histRes.data.history;
    assert.ok(history.length >= 4);
    // Latest is newest rev; rev 2 should have coalesced title old='Server aufsetzen' -> new='Podman + Postgres aufsetzen'
    const rev2 = history.find((h) => h.rev === 2);
    assert.equal(rev2.changes.title.old, 'Server aufsetzen');
    assert.equal(rev2.changes.title.new, 'Podman + Postgres aufsetzen');

    // 5. Restore to rev 2 (before list=working / priority=9 / subtask)
    const restored = await alice('POST', `/api/tasks/${taskId}/restore`, { rev: 2 });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.list, 'inbox');
    assert.equal(restored.data.priority, 3);
    assert.equal((restored.data.subtasks || []).length, 0);

    // 6. Delete task -> appears in Trash -> restore from Trash
    const delRes = await alice('DELETE', `/api/tasks/${taskId}`);
    assert.equal(delRes.status, 200);
    const trashRes = await alice('GET', '/api/trash');
    assert.equal(trashRes.status, 200);
    assert.equal(trashRes.data.deleted.length, 1);
    assert.equal(trashRes.data.deleted[0].taskId, taskId);

    const revBeforeDel = trashRes.data.deleted[0].rev;
    const unDeleted = await alice('POST', `/api/tasks/${taskId}/restore`, { rev: revBeforeDel });
    assert.equal(unDeleted.status, 200);
    assert.equal(unDeleted.data.title, 'Podman + Postgres aufsetzen');

    // 7. API Token (Bearer) works for MCP-style requests and records actor as "(mcp)"
    const tokRes = await alice('POST', '/api/auth/tokens', { label: 'MCP-Test' });
    assert.equal(tokRes.status, 201);
    assert.ok(tokRes.data.token.startsWith('mtd_'));

    const mcpTask = await fetch(srv.baseUrl + '/api/tasks', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokRes.data.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Via MCP erstellt', list: 'backlog' }),
    });
    assert.equal(mcpTask.status, 201);
    const mcpCreated = await mcpTask.json();
    const mcpHist = await alice('GET', `/api/tasks/${mcpCreated.id}/history`);
    assert.equal(mcpHist.data.history[0].actor, 'alice (mcp)');

    // 8. Tag rename/merge
    await alice('PATCH', '/api/tags/Infra', { name: 'Job' });
    const afterMerge = await alice('GET', `/api/tasks/${taskId}`);
    assert.deepEqual(afterMerge.data.tags, ['Job']);
  } finally {
    await srv.close();
  }
});

test('JSON migration imports tasks, extras, tags, and rewrites appimg:///', async () => {
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  await db.initSchema();
  const { createStore } = require('../server/store');
  const store = createStore(db);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-mig-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'demo.png'), Buffer.from('png-content'));
    const user = await store.createUser({ username: 'roland', password: 'pw1234' });

    const sample = {
      tags: ['Privat', 'Arbeit', 'Unbenutzt'],
      tasks: [
        {
          id: 't_old_1',
          title: 'Altbestand',
          list: 'backlog',
          done: false,
          createdAt: '2026-11-20T10:00:00.000Z',
          note: '<p>Siehe <img src="appimg:///demo.png"></p>',
          tags: ['Arbeit'],
          priority: 7,
          workDays: ['2026-11-20'],
          workHours: { '2026-11-20': 2 },
          subtasks: [{ id: 's1', title: 'Schritt 1', done: true, note: '<img src="appimg:///demo.png">' }],
          comments: [{ id: 'c1', text: 'Erster Kommentar', createdAt: '2026-11-20T11:00:00.000Z' }],
        },
      ],
      days: {
        '2026-11-20': {
          notes: '<p>Tagesnotiz <img src="appimg:///demo.png"></p>',
          extras: [{ id: 'x1', title: 'Retro', hours: 1 }],
        },
      },
    };

    const stats1 = await migrateJsonToStore(store, db, { userId: user.id, data: sample, attachmentsDir: tmpDir });
    assert.equal(stats1.attImported, 1);
    assert.equal(stats1.tasksImported, 1);
    assert.equal(stats1.extrasImported, 1);

    // Idempotent second run imports 0 duplicates
    const stats2 = await migrateJsonToStore(store, db, { userId: user.id, data: sample, attachmentsDir: tmpDir });
    assert.equal(stats2.attImported, 0);
    assert.equal(stats2.tasksImported, 0);
    assert.equal(stats2.extrasImported, 0);

    const state = await store.getState(user.id);
    assert.equal(state.tasks.length, 1);
    assert.match(state.tasks[0].note, /\/api\/attachments\/att/);
    assert.match(state.tasks[0].subtasks[0].note, /\/api\/attachments\/att/);
    assert.match(state.days['2026-11-20'].notes, /\/api\/attachments\/att/);
    assert.ok(state.tags.includes('Unbenutzt'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await db.close();
  }
});
