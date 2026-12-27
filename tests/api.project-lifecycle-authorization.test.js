'use strict';

/** Project lifecycle REST authorization matrix. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Project lifecycle routes return 404 for unreadable projects and 403 for viewers', async () => {
  const srv = await startTestServer();
  try {
    const owner = createCookieClient(srv.baseUrl);
    await owner('POST', '/api/auth/setup', { username: 'owner', password: 'geheim' });
    await srv.store.createUser({ username: 'outsider', password: 'geheim' });
    const viewer = await srv.store.createUser({ username: 'viewer', password: 'geheim' });
    const project = (await owner('POST', '/api/projects', { name: 'Lifecycle' })).data;
    await owner('POST', `/api/projects/${project.id}/members`, { username: 'viewer', role: 'viewer' });
    const outsiderClient = createCookieClient(srv.baseUrl);
    await outsiderClient('POST', '/api/auth/login', { username: 'outsider', password: 'geheim' });
    const viewerClient = createCookieClient(srv.baseUrl);
    await viewerClient('POST', '/api/auth/login', { username: 'viewer', password: 'geheim' });
    for (const action of ['complete', 'reopen', 'archive']) {
      assert.equal((await outsiderClient('POST', `/api/projects/${project.id}/${action}`, {})).data.code, 'NOT_FOUND');
      assert.equal((await viewerClient('POST', `/api/projects/${project.id}/${action}`, {})).data.code, 'PROJECT_FORBIDDEN');
      assert.equal((await owner('POST', `/api/projects/missing/${action}`, {})).data.code, 'NOT_FOUND');
    }
    assert.equal((await outsiderClient('DELETE', `/api/projects/${project.id}`)).data.code, 'NOT_FOUND');
    assert.equal((await viewerClient('DELETE', `/api/projects/${project.id}`)).data.code, 'PROJECT_FORBIDDEN');
    assert.equal((await owner('DELETE', '/api/projects/missing')).data.code, 'NOT_FOUND');
    const unchanged = (await owner('GET', `/api/projects/${project.id}`)).data;
    assert.equal(unchanged.id, project.id);
    assert.equal(unchanged.status, 'active');
    assert.equal(unchanged.completedAt, null);
    assert.equal(unchanged.archivedAt, null);
    assert.equal(viewer.id, (await owner('GET', `/api/projects/${project.id}/members`)).data.members.find((member) => member.username === 'viewer').id);
  } finally {
    await srv.close();
  }
});
