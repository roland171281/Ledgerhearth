'use strict';

/** Project-time extra authorization and post-revocation projection tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Authorization matrix: day extras hide revoked project links and allow clearing them', async () => {
  const srv = await startTestServer();
  try {
    const owner = createCookieClient(srv.baseUrl);
    await owner('POST', '/api/auth/setup', { username: 'owner', password: 'secret' });
    const project = (await owner('POST', '/api/projects', { name: 'Shared time' })).data;
    const privateProject = (await owner('POST', '/api/projects', { name: 'Private time' })).data;
    const viewerUser = await srv.store.createUser({ username: 'viewer', password: 'secret' });
    await owner('POST', `/api/projects/${project.id}/members`, { username: 'viewer', role: 'viewer' });
    const viewer = createCookieClient(srv.baseUrl);
    await viewer('POST', '/api/auth/login', { username: 'viewer', password: 'secret' });

    const created = await viewer('POST', '/api/days/2026-12-26/extras', {
      title: 'Planning', hours: 1.5, projectId: project.id,
    });
    assert.equal(created.status, 201);
    await owner('DELETE', `/api/projects/${project.id}/members/${viewerUser.id}`);

    const state = await viewer('GET', '/api/state');
    const extra = state.data.days['2026-12-26'].extras.find((item) => item.id === created.data.id);
    assert.deepEqual({ title: extra.title, hours: extra.hours, projectId: extra.projectId }, {
      title: 'Planning', hours: 1.5, projectId: null,
    });
    const stored = await srv.db.query('SELECT project_id FROM day_extras WHERE id = $1', [created.data.id]);
    assert.equal(stored.rows[0].project_id, project.id);

    const deniedCreate = await viewer('POST', '/api/days/2026-12-26/extras', {
      title: 'Blocked', projectId: project.id,
    });
    assert.equal(deniedCreate.status, 404);
    const deniedReplace = await viewer('PATCH', `/api/extras/${created.data.id}`, { projectId: privateProject.id });
    assert.equal(deniedReplace.status, 404);
    const afterDenials = await srv.db.query('SELECT project_id FROM day_extras WHERE id = $1', [created.data.id]);
    assert.equal(afterDenials.rows[0].project_id, project.id);

    const cleared = await viewer('PATCH', `/api/extras/${created.data.id}`, { projectId: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.projectId, null);
    const persisted = await srv.db.query('SELECT project_id FROM day_extras WHERE id = $1', [created.data.id]);
    assert.equal(persisted.rows[0].project_id, null);
  } finally {
    await srv.close();
  }
});

test('Authorization matrix: deleting a project preserves personal time extras', async () => {
  const srv = await startTestServer();
  try {
    const owner = createCookieClient(srv.baseUrl);
    await owner('POST', '/api/auth/setup', { username: 'owner', password: 'secret' });
    const project = (await owner('POST', '/api/projects', { name: 'Deleted project' })).data;
    const created = await owner('POST', '/api/days/2026-12-27/extras', {
      title: 'Planning', hours: 2.25, projectId: project.id,
    });
    assert.equal(created.status, 201);

    const deleted = await owner('DELETE', `/api/projects/${project.id}`);
    assert.equal(deleted.status, 200);
    const stored = await srv.db.query('SELECT title, hours, project_id FROM day_extras WHERE id = $1', [created.data.id]);
    assert.deepEqual({ ...stored.rows[0], hours: Number(stored.rows[0].hours) }, {
      title: 'Planning', hours: 2.25, project_id: null,
    });
    const state = await owner('GET', '/api/state');
    assert.deepEqual(state.data.days['2026-12-27'].extras.map(({ id, title, hours, projectId }) => ({ id, title, hours, projectId })), [
      { id: created.data.id, title: 'Planning', hours: 2.25, projectId: null },
    ]);
  } finally {
    await srv.close();
  }
});
