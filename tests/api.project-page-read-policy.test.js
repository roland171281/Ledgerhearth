'use strict';

/** Project page reads use the explicit shared authorization action. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Project page reads allow members and conceal pages from outsiders', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = createCookieClient(srv.baseUrl);
  await owner('POST', '/api/auth/setup', { username: 'page-reader-owner', password: 'secret' });
  const viewerRecord = await srv.store.createUser({ username: 'page-reader-viewer', password: 'secret' });
  await srv.store.createUser({ username: 'page-reader-outsider', password: 'secret' });
  const viewer = createCookieClient(srv.baseUrl);
  const outsider = createCookieClient(srv.baseUrl);
  await viewer('POST', '/api/auth/login', { username: 'page-reader-viewer', password: 'secret' });
  await outsider('POST', '/api/auth/login', { username: 'page-reader-outsider', password: 'secret' });
  const project = (await owner('POST', '/api/projects', { name: 'Page read policy' })).data;
  const page = (await owner('POST', `/api/projects/${project.id}/pages`, { title: 'Visible page' })).data;
  await owner('POST', `/api/projects/${project.id}/members`, { username: viewerRecord.username, role: 'viewer' });

  const viewerProject = await viewer('GET', `/api/projects/${project.id}`);
  assert.equal(viewerProject.data.capabilities.readPages, true);
  const pages = await viewer('GET', `/api/projects/${project.id}/pages`);
  assert.equal(pages.status, 200);
  assert.equal(pages.data.pages[0].id, page.id);
  const state = await viewer('GET', '/api/state');
  assert.equal(state.data.projects.find((item) => item.id === project.id).pages[0].id, page.id);
  assert.equal((await outsider('GET', `/api/projects/${project.id}/pages`)).status, 404);
  assert.equal((await outsider('GET', '/api/state')).data.projects.some((item) => item.id === project.id), false);
});
