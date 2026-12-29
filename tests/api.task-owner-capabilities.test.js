'use strict';

/** API matrix for a project viewer who owns a shared task. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Task owner keeps task capabilities while remaining a project viewer', async () => {
  const srv = await startTestServer();
  try {
    const owner = createCookieClient(srv.baseUrl);
    await owner('POST', '/api/auth/setup', { username: 'owner', password: 'secret' });
    const viewerUser = await srv.store.createUser({ username: 'viewer', password: 'secret' });
    const project = (await owner('POST', '/api/projects', { name: 'Viewer-owned task' })).data;
    await owner('POST', `/api/projects/${project.id}/members`, { username: 'viewer', role: 'viewer' });
    const task = (await owner('POST', '/api/tasks', { title: 'Transfer to viewer', projectId: project.id })).data;
    assert.equal((await owner('PATCH', `/api/tasks/${task.id}`, { ownerId: viewerUser.id })).status, 200);
    const viewer = createCookieClient(srv.baseUrl);
    await viewer('POST', '/api/auth/login', { username: 'viewer', password: 'secret' });

    const projectView = (await viewer('GET', '/api/projects')).data.projects.find((item) => item.id === project.id);
    assert.equal(projectView.role, 'viewer');
    assert.equal(projectView.capabilities.manage, false);
    assert.equal(projectView.capabilities.editTasks, false);
    const projectWrite = await viewer('PATCH', `/api/projects/${project.id}`, { description: 'Not permitted' });
    assert.equal(projectWrite.status, 403);
    assert.equal(projectWrite.data.code, 'PROJECT_FORBIDDEN');
    assert.equal((await owner('GET', `/api/projects/${project.id}`)).data.description, '');
    const stateTask = (await viewer('GET', '/api/state')).data.tasks.find((item) => item.id === task.id);
    const directTask = (await viewer('GET', `/api/tasks/${task.id}`)).data;
    assert.deepEqual(Object.values(stateTask.capabilities), Array(12).fill(true));
    assert.deepEqual(directTask.capabilities, stateTask.capabilities);
    assert.equal((await viewer('PATCH', `/api/tasks/${task.id}`, { title: 'Viewer owns it' })).status, 200);
    assert.equal((await viewer('POST', `/api/tasks/${task.id}/comments`, { text: 'Task-owner comment' })).status, 201);
  } finally {
    await srv.close();
  }
});
