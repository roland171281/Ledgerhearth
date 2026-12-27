'use strict';

/** Project page ordering validation and no-side-effect checks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

async function setupPages() {
  const srv = await startTestServer();
  const owner = createCookieClient(srv.baseUrl);
  await owner('POST', '/api/auth/setup', { username: 'page-owner', password: 'secret' });
  const project = (await owner('POST', '/api/projects', { name: 'Page order policy' })).data;
  const first = (await owner('POST', `/api/projects/${project.id}/pages`, { title: 'First' })).data;
  const second = (await owner('POST', `/api/projects/${project.id}/pages`, { title: 'Second' })).data;
  return { srv, owner, project, first, second };
}

async function capturePageState(owner, projectId) {
  const [pages, history] = await Promise.all([
    owner('GET', `/api/projects/${projectId}/pages`),
    owner('GET', `/api/projects/${projectId}/history`),
  ]);
  return { pages: pages.data.pages, history: history.data.history };
}

test('Project page order rejects duplicate IDs without mutation', async () => {
  const { srv, owner, project, first, second } = await setupPages();
  try {
    const before = await capturePageState(owner, project.id);
    const response = await owner('PATCH', `/api/projects/${project.id}/pages/order`, {
      ids: [second.id, second.id, first.id],
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'VALIDATION_ERROR');
    assert.deepEqual(await capturePageState(owner, project.id), before);
  } finally { await srv.close(); }
});

test('Project page order rejects foreign IDs without mutation', async () => {
  const { srv, owner, project, first, second } = await setupPages();
  try {
    const before = await capturePageState(owner, project.id);
    const response = await owner('PATCH', `/api/projects/${project.id}/pages/order`, {
      ids: [second.id, 'pg_foreign', first.id],
    });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'VALIDATION_ERROR');
    assert.deepEqual(await capturePageState(owner, project.id), before);
  } finally { await srv.close(); }
});
