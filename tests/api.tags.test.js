'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Tags: create, rename/merge, delete und Normalisierung', async () => {
    // Personal registry changes are independent from labels already stored on tasks.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });

    // Create tag.
    const c1 = await alice('POST', '/api/tags', { name: 'Arbeit' });
    assert.equal(c1.status, 201);
    assert.equal(c1.data.name, 'Arbeit');

    // A duplicate (case-insensitive) must not appear twice.
    await alice('POST', '/api/tags', { name: 'arbeit' });
    const t1 = await alice('POST', '/api/tasks', { title: 'T1', tags: ['Arbeit'] });
    assert.deepEqual(t1.data.tags, ['Arbeit']);

    // Merge affects only the personal registry; an existing task keeps its label.
    await alice('POST', '/api/tags', { name: 'Job' });
    const t2 = await alice('POST', '/api/tasks', { title: 'T2', tags: ['Job'] });
    const merge = await alice('PATCH', `/api/tags/${encodeURIComponent('Job')}`, { name: 'Arbeit' });
    assert.equal(merge.status, 200);

    const t2after = await alice('GET', `/api/tasks/${t2.data.id}`);
    assert.deepEqual(t2after.data.tags, ['Job']);

    // Rename (actual rename) changes the name.
    const ren = await alice('PATCH', `/api/tags/${encodeURIComponent('Arbeit')}`, { name: 'Beruf' });
    assert.equal(ren.status, 200);
    const t1after = await alice('GET', `/api/tasks/${t1.data.id}`);
    assert.deepEqual(t1after.data.tags, ['Arbeit']);

    // Deleting a registry entry does not remove a task label.
    const del = await alice('DELETE', `/api/tags/${encodeURIComponent('Beruf')}`);
    assert.equal(del.status, 200);
    const t1gone = await alice('GET', `/api/tasks/${t1.data.id}`);
    assert.deepEqual(t1gone.data.tags, ['Arbeit']);

    // Unknown tag => 404.
    const delMissing = await alice('DELETE', `/api/tags/${encodeURIComponent('Nope')}`);
    assert.equal(delMissing.status, 404);
  } finally {
    await srv.close();
  }
});

test('Shared task labels do not modify either member personal tag registry', async () => {
  const srv = await startTestServer();
  try {
    const owner = createCookieClient(srv.baseUrl);
    await owner('POST', '/api/auth/setup', { username: 'label-owner', password: 'secret' });
    const project = (await owner('POST', '/api/projects', { name: 'Labels' })).data;
    await owner('POST', '/api/tags', { name: 'Personal' });
    const editorUser = await srv.store.createUser({ username: 'label-editor', password: 'secret' });
    await owner('POST', `/api/projects/${project.id}/members`, { username: editorUser.username, role: 'editor' });
    const editor = createCookieClient(srv.baseUrl);
    await editor('POST', '/api/auth/login', { username: editorUser.username, password: 'secret' });
    const task = await owner('POST', '/api/tasks', {
      title: 'Shared labels', projectId: project.id, tags: ['Owner label'],
    });
    const changed = await editor('PATCH', `/api/tasks/${task.data.id}`, { tags: ['Editor label'] });
    assert.equal(changed.status, 200);
    assert.deepEqual(changed.data.tags, ['Editor label']);

    const ownerState = (await owner('GET', '/api/state')).data;
    const editorState = (await editor('GET', '/api/state')).data;
    assert.deepEqual(ownerState.tags, ['Personal']);
    assert.deepEqual(editorState.tags, []);
    assert.deepEqual(ownerState.tasks.find((item) => item.id === task.data.id).tags, ['Editor label']);
    assert.deepEqual(editorState.tasks.find((item) => item.id === task.data.id).tags, ['Editor label']);

    await owner('POST', '/api/tags', { name: 'Owner label' });
    await owner('DELETE', '/api/tags/Personal');
    const afterRegistryDelete = (await owner('GET', `/api/tasks/${task.data.id}`)).data;
    assert.deepEqual(afterRegistryDelete.tags, ['Editor label']);
  } finally {
    await srv.close();
  }
});

test('Authorization matrix: administrators cannot read or change another user personal tags', async () => {
  const srv = await startTestServer();
  try {
    const admin = createCookieClient(srv.baseUrl);
    assert.equal((await admin('POST', '/api/auth/setup', {
      username: 'tag-admin', password: 'secret',
    })).status, 201);
    const ownerUser = await srv.store.createUser({ username: 'tag-owner', password: 'secret' });
    const owner = createCookieClient(srv.baseUrl);
    assert.equal((await owner('POST', '/api/auth/login', {
      username: 'tag-owner', password: 'secret',
    })).status, 200);
    assert.equal((await owner('POST', '/api/tags', { name: 'Private registry tag' })).status, 201);

    const ownerState = await owner('GET', '/api/state');
    const adminState = await admin('GET', '/api/state');
    assert.deepEqual(ownerState.data.tags, ['Private registry tag']);
    assert.deepEqual(adminState.data.tags, []);

    for (const response of [
      await admin('PATCH', '/api/tags/Private%20registry%20tag', { name: 'Changed by admin' }),
      await admin('DELETE', '/api/tags/Private%20registry%20tag'),
    ]) {
      assert.equal(response.status, 404);
      assert.equal(response.data.code, 'NOT_FOUND');
    }
    const saved = await srv.db.query('SELECT user_id, name FROM tags WHERE name = $1', ['Private registry tag']);
    assert.deepEqual(saved.rows, [{ user_id: ownerUser.id, name: 'Private registry tag' }]);
  } finally {
    await srv.close();
  }
});
