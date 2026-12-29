'use strict';

/** Project management REST authorization matrix. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Project management routes return 404 for outsiders and 403 for viewers', async () => {
  const srv = await startTestServer();
  try {
    const owner = createCookieClient(srv.baseUrl);
    await owner('POST', '/api/auth/setup', { username: 'owner', password: 'geheim' });
    const member = await srv.store.createUser({ username: 'member', password: 'geheim' });
    await srv.store.createUser({ username: 'invitee', password: 'geheim' });
    await srv.store.createUser({ username: 'outsider', password: 'geheim' });
    const project = (await owner('POST', '/api/projects', { name: 'Managed' })).data;
    await owner('POST', `/api/projects/${project.id}/members`, { username: 'member', role: 'editor' });
    const viewer = await srv.store.createUser({ username: 'viewer', password: 'geheim' });
    await owner('POST', `/api/projects/${project.id}/members`, { username: 'viewer', role: 'viewer' });
    const clients = {};
    for (const username of ['member', 'viewer', 'outsider']) {
      clients[username] = createCookieClient(srv.baseUrl);
      await clients[username]('POST', '/api/auth/login', { username, password: 'geheim' });
    }
    for (const [client, status, code] of [
      [clients.outsider, 404, 'NOT_FOUND'],
      [clients.viewer, 403, 'PROJECT_FORBIDDEN'],
      [clients.member, 403, 'PROJECT_FORBIDDEN'],
    ]) {
      const responses = [
        await client('PATCH', `/api/projects/${project.id}`, { name: 'Unauthorized rename' }),
        await client('GET', `/api/projects/${project.id}/share-candidates`),
        await client('POST', `/api/projects/${project.id}/members`, { username: 'invitee', role: 'viewer' }),
        await client('PATCH', `/api/projects/${project.id}/members/${member.id}`, { role: 'viewer' }),
        await client('DELETE', `/api/projects/${project.id}/members/${member.id}`),
      ];
      for (const response of responses) {
        assert.equal(response.status, status);
        assert.equal(response.data.code, code);
      }
      const missing = await client('PATCH', '/api/projects/missing-project', { name: 'Missing rename' });
      assert.equal(missing.status, 404);
      assert.equal(missing.data.code, 'NOT_FOUND');
    }
    assert.equal((await owner('GET', `/api/projects/${project.id}`)).data.name, 'Managed');
    const memberships = (await owner('GET', `/api/projects/${project.id}/members`)).data.members;
    assert.equal(memberships.some((item) => item.username === 'invitee'), false);
    assert.equal(memberships.find((item) => item.username === 'member').role, 'editor');
    assert.equal(memberships.find((item) => item.username === 'viewer').id, viewer.id);
  } finally {
    await srv.close();
  }
});
