'use strict';

/** API tests for final task owner and project assignment invariants. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('task assignment denies moves that leave the owner outside the destination', async () => {
  const f = await setupAssignmentFixture();
  try {
    const task = await createBobTask(f);
    const moved = await f.alice('PATCH', `/api/tasks/${task.id}`, { projectId: f.destination.id });
    assert.equal(moved.status, 400);
    assert.equal(moved.data.code, 'VALIDATION_ERROR');
    assert.equal((await f.alice('GET', `/api/tasks/${task.id}`)).data.projectId, f.source.id);
    const detached = await f.alice('PATCH', `/api/tasks/${task.id}`, { projectId: null });
    assert.equal(detached.status, 403);
    assert.equal(detached.data.code, 'FORBIDDEN');
  } finally { await f.srv.close(); }
});

test('task assignment allows owner detach and atomic transfer to an active viewer', async () => {
  const f = await setupAssignmentFixture();
  try {
    const detached = await createBobTask(f);
    assert.equal((await f.bobClient('PATCH', `/api/tasks/${detached.id}`, {
      projectId: null, ownerId: f.bob.id,
    })).status, 200);
    assert.equal((await f.bobClient('GET', `/api/tasks/${detached.id}`)).data.projectId, null);
    const task = await createBobTask(f);
    const moved = await f.alice('PATCH', `/api/tasks/${task.id}`, {
      projectId: f.destination.id, ownerId: f.carol.id,
    });
    assert.equal(moved.status, 200);
    assert.deepEqual(moved.data, { id: task.id, ownerId: f.carol.id, ok: true });
    const createdByAlice = (await f.alice('POST', '/api/tasks', {
      title: 'Owner clear', projectId: f.destination.id,
    })).data;
    assert.equal((await f.alice('PATCH', `/api/tasks/${createdByAlice.id}`, { ownerId: f.carol.id })).status, 200);
    const cleared = await f.alice('PATCH', `/api/tasks/${createdByAlice.id}`, { ownerId: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.ownerId, f.aliceId);
  } finally { await f.srv.close(); }
});

test('task assignment rejects an inactive owner without changing the task', async () => {
  const f = await setupAssignmentFixture();
  try {
    const task = (await f.alice('POST', '/api/tasks', {
      title: 'Active destination', projectId: f.destination.id,
    })).data;
    await f.srv.db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [f.dave.id]);
    const transfer = await f.alice('PATCH', `/api/tasks/${task.id}`, { ownerId: f.dave.id });
    assert.equal(transfer.status, 400);
    assert.equal(transfer.data.code, 'VALIDATION_ERROR');
    assert.equal((await f.alice('GET', `/api/tasks/${task.id}`)).data.ownerId, f.aliceId);
  } finally { await f.srv.close(); }
});

test('task assignment accepts an unchanged completed project while editing task fields', async () => {
  const f = await setupAssignmentFixture();
  try {
    const task = (await f.alice('POST', '/api/tasks', {
      title: 'Completed project task', projectId: f.source.id, done: true,
    })).data;
    assert.equal((await f.alice('POST', `/api/projects/${f.source.id}/complete`, {})).status, 200);
    const update = await f.alice('PATCH', `/api/tasks/${task.id}`, {
      projectId: f.source.id, title: 'Still editable',
    });
    assert.equal(update.status, 200);
    assert.equal(update.data.title, 'Still editable');
    assert.equal(update.data.projectId, f.source.id);
  } finally { await f.srv.close(); }
});

async function setupAssignmentFixture() {
  const srv = await startTestServer();
  const alice = createCookieClient(srv.baseUrl);
  await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
  const aliceId = (await srv.store.getUserByUsername('alice')).id;
  const bob = await srv.store.createUser({ username: 'bob', password: 'geheim' });
  const carol = await srv.store.createUser({ username: 'carol', password: 'geheim' });
  const dave = await srv.store.createUser({ username: 'dave', password: 'geheim' });
  const source = (await alice('POST', '/api/projects', { name: 'Source' })).data;
  const destination = (await alice('POST', '/api/projects', { name: 'Destination' })).data;
  await addMember(alice, source, 'bob', 'editor');
  await addMember(alice, destination, 'carol', 'viewer');
  await addMember(alice, destination, 'dave', 'editor');
  const bobClient = createCookieClient(srv.baseUrl);
  await bobClient('POST', '/api/auth/login', { username: 'bob', password: 'geheim' });
  return { srv, alice, aliceId, bob, carol, dave, source, destination, bobClient };
}

async function addMember(client, project, username, role) {
  const response = await client('POST', `/api/projects/${project.id}/members`, { username, role });
  assert.equal(response.status, 201);
}

async function createBobTask(fixture) {
  return (await fixture.bobClient('POST', '/api/tasks', {
    title: 'Assignment check', projectId: fixture.source.id,
  })).data;
}
