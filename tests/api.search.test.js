'use strict';

/** API integration coverage for unified search and tenant isolation. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient, createLoggedInClient } = require('./helpers/test-server');

test('Search API: indexes content, filters by type, and applies project access rules', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = createCookieClient(srv.baseUrl);
  assert.equal((await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' })).status, 201);
  const bob = (await createLoggedInClient(srv, { username: 'bob', password: 'geheim' })).client;
  const dave = (await createLoggedInClient(srv, { username: 'dave', password: 'geheim' })).client;

  const task = (await alice('POST', '/api/tasks', {
    title: 'Search task', note: '<p>quasarprivate content</p>',
  })).data;
  await alice('POST', `/api/tasks/${task.id}/comments`, { text: 'quasarcomment details' });
  await alice('PUT', '/api/days/2026-12-22/notes', { notes: '<p>quasardiary reflection</p>' });
  const project = (await alice('POST', '/api/projects', {
    name: 'Search project', description: '<p>quasar project summary</p>',
  })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'editor' });
  const sharedTask = (await alice('POST', '/api/tasks', { title: 'Shared task', projectId: project.id })).data;
  await alice('POST', `/api/tasks/${sharedTask.id}/comments`, { text: 'quasarmovedcomment details' });
  const page = (await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Search page', content: '<p>quasarpagedoc content</p>',
  })).data;
  await alice('POST', `/api/projects/${project.id}/comments`, { text: 'quasarprojectcomment details' });

  const ownResults = await alice('GET', '/api/search?q=quasarprivate');
  assert.equal(ownResults.status, 200);
  assert.equal(ownResults.data.results[0].type, 'task');
  assert.equal(ownResults.data.results[0].id, task.id);
  assert.match(ownResults.data.results[0].snippet, /quasarprivate/);
  assert.equal(ownResults.data.counts.task, 1);
  assert.equal(ownResults.data.counts.comment, 0);
  const prefixResults = await alice('GET', '/api/search?q=quasarpriva');
  assert.equal(prefixResults.data.results[0].id, task.id);
  const taskComment = (await alice('GET', '/api/search?q=quasarcomment')).data.results[0];
  assert.equal(taskComment.type, 'comment');
  assert.equal(taskComment.taskId, task.id);
  const dayNote = (await alice('GET', '/api/search?q=quasardiary')).data.results[0];
  assert.equal(dayNote.type, 'day_note');
  assert.equal(dayNote.workDate, '2026-12-22');
  assert.equal((await bob('GET', '/api/search?q=quasarprivate')).data.results.length, 0);

  const shared = await bob('GET', '/api/search?q=quasarpagedoc');
  assert.equal(shared.status, 200);
  assert.equal(shared.data.results[0].id, page.id);
  assert.equal(shared.data.results[0].projectId, project.id);
  const projectComment = await bob('GET', '/api/search?q=quasarprojectcomment');
  assert.equal(projectComment.data.results[0].type, 'project_comment');
  assert.equal((await bob('GET', '/api/search?q=quasarmovedcomment')).data.results.length, 1);
  assert.equal((await alice('PATCH', `/api/tasks/${sharedTask.id}`, { projectId: null })).status, 200);
  assert.equal((await bob('GET', '/api/search?q=quasarmovedcomment')).data.results.length, 0);
  assert.equal((await dave('GET', '/api/search?q=quasarpagedoc')).data.results.length, 0);

  const projectOnly = await bob('GET', `/api/search?q=search&projectId=${project.id}&types=project,project_page`);
  assert.equal(projectOnly.status, 200);
  assert.equal(projectOnly.data.counts.project, 1);
  assert.equal(projectOnly.data.counts.project_page, 1);
  assert.deepEqual(new Set(projectOnly.data.results.map((result) => result.type)), new Set(['project', 'project_page']));
  assert.equal((await alice('GET', '/api/search?q=quasar&types=unknown')).status, 400);
  assert.equal((await alice('GET', '/api/search?q=')).status, 400);
});

test('Search API: rejects unauthenticated requests', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const client = createCookieClient(srv.baseUrl);
  assert.equal((await client('GET', '/api/search?q=anything')).status, 401);
});
