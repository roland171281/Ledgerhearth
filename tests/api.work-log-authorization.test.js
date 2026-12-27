'use strict';

/** API authorization matrix for private work-log actions on shared tasks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

async function setupWorkLogActors() {
  const srv = await startTestServer();
  const owner = createCookieClient(srv.baseUrl);
  await owner('POST', '/api/auth/setup', { username: 'log-owner', password: 'secret' });
  const editorUser = await srv.store.createUser({ username: 'log-editor', password: 'secret' });
  const viewerUser = await srv.store.createUser({ username: 'log-viewer', password: 'secret' });
  const outsiderUser = await srv.store.createUser({ username: 'log-outsider', password: 'secret' });
  const project = (await owner('POST', '/api/projects', { name: 'Work log policy' })).data;
  await owner('POST', `/api/projects/${project.id}/members`, { username: editorUser.username, role: 'editor' });
  await owner('POST', `/api/projects/${project.id}/members`, { username: viewerUser.username, role: 'viewer' });
  const clients = { owner, editor: createCookieClient(srv.baseUrl), viewer: createCookieClient(srv.baseUrl), outsider: createCookieClient(srv.baseUrl) };
  for (const [client, username] of [[clients.editor, editorUser.username], [clients.viewer, viewerUser.username], [clients.outsider, outsiderUser.username]]) {
    await client('POST', '/api/auth/login', { username, password: 'secret' });
  }
  const task = (await owner('POST', '/api/tasks', { title: 'Shared work', projectId: project.id })).data;
  return { srv, clients, actorIds: { owner: (await srv.store.getUserByUsername('log-owner')).id,
    editor: editorUser.id, viewer: viewerUser.id }, project, task };
}

async function actorWorkHours(db, userId, taskId, date) {
  const result = await db.query(
    'SELECT hours FROM work_logs WHERE user_id = $1 AND task_id = $2 AND work_date = $3',
    [userId, taskId, date]
  );
  return result.rows.map((row) => Number(row.hours));
}

test('Authorization matrix: project owners, editors and viewers can create, update and delete own work logs', async () => {
  const { srv, clients, actorIds, task } = await setupWorkLogActors();
  try {
    for (const [role, client] of [['owner', clients.owner], ['editor', clients.editor], ['viewer', clients.viewer]]) {
      const date = `2026-12-${role === 'owner' ? '21' : role === 'editor' ? '22' : '23'}`;
      assert.equal((await client('PUT', `/api/tasks/${task.id}/work/${date}`, { hours: 1 })).status, 200, `${role} create`);
      assert.deepEqual(await actorWorkHours(srv.db, actorIds[role], task.id, date), [1], `${role} creates own row`);
      assert.equal((await client('PUT', `/api/tasks/${task.id}/work/${date}`, { hours: 2 })).status, 200, `${role} update`);
      assert.deepEqual(await actorWorkHours(srv.db, actorIds[role], task.id, date), [2], `${role} updates own row`);
      const removed = await client('DELETE', `/api/tasks/${task.id}/work/${date}`);
      assert.equal(removed.status, 200, `${role} delete`);
      assert.equal(removed.data.ok, true, `${role} deletes their own row`);
      assert.deepEqual(await actorWorkHours(srv.db, actorIds[role], task.id, date), [], `${role} deletes own row`);
    }
  } finally {
    await srv.close();
  }
});

test('Authorization matrix: outsiders cannot write logs or delete another actor work', async () => {
  const { srv, clients, task } = await setupWorkLogActors();
  try {
    const date = '2026-12-24';
    await clients.owner('PUT', `/api/tasks/${task.id}/work/${date}`, { hours: 1.25 });
    const deniedCreate = await clients.outsider('PUT', `/api/tasks/${task.id}/work/${date}`, { hours: 5 });
    assert.equal(deniedCreate.status, 404);
    assert.equal(deniedCreate.data.code, 'NOT_FOUND');
    const deniedDelete = await clients.outsider('DELETE', `/api/tasks/${task.id}/work/${date}`);
    assert.equal(deniedDelete.status, 404);
    assert.equal(deniedDelete.data.code, 'NOT_FOUND');
    const otherActorDelete = await clients.editor('DELETE', `/api/tasks/${task.id}/work/${date}`);
    assert.equal(otherActorDelete.status, 200);
    assert.equal(otherActorDelete.data.ok, false);
    const remaining = (await srv.db.query(
      'SELECT user_id, hours FROM work_logs WHERE task_id = $1 AND work_date = $2', [task.id, date]
    )).rows.map((row) => ({ user_id: row.user_id, hours: Number(row.hours) }));
    assert.deepEqual(remaining, [{ user_id: (await srv.store.getUserByUsername('log-owner')).id, hours: 1.25 }]);
  } finally {
    await srv.close();
  }
});

test('Authorization matrix: revoked project members retain diary hours without task navigation IDs', async () => {
  const { srv, clients, actorIds, project, task } = await setupWorkLogActors();
  try {
    const date = '2026-12-25';
    assert.equal((await clients.editor('PUT', `/api/tasks/${task.id}/work/${date}`, { hours: 1.75 })).status, 200);
    assert.equal((await clients.owner('DELETE', `/api/projects/${project.id}/members/${actorIds.editor}`)).status, 200);
    assert.equal((await clients.editor('GET', `/api/tasks/${task.id}`)).status, 404);
    const state = (await clients.editor('GET', '/api/state')).data;
    assert.equal(state.tasks.some((row) => row.id === task.id), false);
    const entry = state.days[date].extras.find((row) => row.historical);
    assert.ok(entry);
    assert.equal(entry.title, task.title);
    assert.equal(entry.hours, 1.75);
    assert.equal(Object.hasOwn(entry, 'taskId'), false);
    assert.equal(Object.hasOwn(entry, 'projectId'), false);
    assert.equal(entry.id.includes(task.id), false);
  } finally {
    await srv.close();
  }
});
