'use strict';

/** Server-derived task capabilities across project roles. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Task API returns policy-derived capabilities for owner, editor, viewer and outsider', async () => {
  const srv = await startTestServer();
  try {
    const owner = createCookieClient(srv.baseUrl);
    await owner('POST', '/api/auth/setup', { username: 'owner', password: 'geheim' });
    await srv.store.createUser({ username: 'editor', password: 'geheim' });
    await srv.store.createUser({ username: 'viewer', password: 'geheim' });
    await srv.store.createUser({ username: 'outsider', password: 'geheim' });
    const project = (await owner('POST', '/api/projects', { name: 'Capabilities' })).data;
    await owner('POST', `/api/projects/${project.id}/members`, { username: 'editor', role: 'editor' });
    await owner('POST', `/api/projects/${project.id}/members`, { username: 'viewer', role: 'viewer' });
    const task = (await owner('POST', '/api/tasks', { title: 'Shared', projectId: project.id })).data;
    const clients = {};
    for (const username of ['editor', 'viewer', 'outsider']) {
      clients[username] = createCookieClient(srv.baseUrl);
      await clients[username]('POST', '/api/auth/login', { username, password: 'geheim' });
    }
    const expected = {
      owner: [true, true, true, true, true, true, true, true, true, true, true, true],
      editor: [true, true, true, true, true, false, true, false, false, true, true, true],
      viewer: [true, true, false, false, false, false, false, false, false, false, false, true],
    };
    for (const [name, client] of [['owner', owner], ['editor', clients.editor], ['viewer', clients.viewer]]) {
      const stateTask = (await client('GET', '/api/state')).data.tasks.find((item) => item.id === task.id);
      assert.deepEqual(Object.values(stateTask.capabilities), expected[name]);
      assert.equal(Object.hasOwn(stateTask, 'accessRole'), false);
      const directTask = (await client('GET', `/api/tasks/${task.id}`)).data;
      assert.deepEqual(directTask.capabilities, stateTask.capabilities);
      assert.equal(Object.hasOwn(directTask, 'accessRole'), false);
    }
    assert.equal((await clients.outsider('GET', '/api/state')).data.tasks.some((item) => item.id === task.id), false);
  } finally {
    await srv.close();
  }
});
