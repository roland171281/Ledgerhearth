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
  const projectTitleMatch = (await alice('GET', `/api/search?q=Search&projectId=${project.id}&types=project`)).data.results[0];
  assert.equal(projectTitleMatch.titleMatched, true);
  assert.equal(projectTitleMatch.bodyMatched, false);
  assert.equal(projectTitleMatch.snippet, 'Search project');
  const splitTitleBodyMatch = (await alice('GET', `/api/search?q=Search%20quasar&projectId=${project.id}&types=project`)).data.results[0];
  assert.equal(splitTitleBodyMatch.titleMatched, false);
  assert.equal(splitTitleBodyMatch.bodyMatched, false);
  assert.match(splitTitleBodyMatch.snippet, /quasar project summary/);
  const pageTitleMatch = (await alice('GET', `/api/search?q=Search&projectId=${project.id}&types=project_page`)).data.results[0];
  assert.equal(pageTitleMatch.titleMatched, true);
  assert.equal(pageTitleMatch.bodyMatched, false);
  assert.equal(pageTitleMatch.snippet, 'Search page');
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

test('Search API: project page results support offset pagination', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = createCookieClient(srv.baseUrl);
  await alice('POST', '/api/auth/setup', { username: 'alice', password: 'secret' });
  const project = (await alice('POST', '/api/projects', { name: 'Pagination project' })).data;
  const first = (await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Pagination first', content: '<p>paginationneedle</p>',
  })).data;
  const second = (await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Pagination second', content: '<p>paginationneedle</p>',
  })).data;
  const firstPage = await alice('GET', `/api/search?q=paginationneedle&projectId=${project.id}&types=project_page&limit=1`);
  const nextPage = await alice('GET', `/api/search?q=paginationneedle&projectId=${project.id}&types=project_page&limit=1&offset=1`);
  assert.equal(nextPage.status, 200);
  assert.equal(nextPage.data.counts.project_page, 2);
  assert.equal(firstPage.data.results.length, 1);
  assert.equal(nextPage.data.results.length, 1);
  assert.notEqual(nextPage.data.results[0].id, firstPage.data.results[0].id);
  assert.deepEqual(new Set([firstPage.data.results[0].id, nextPage.data.results[0].id]), new Set([first.id, second.id]));
  const beyondOldLimit = await alice('GET', `/api/search?q=paginationneedle&projectId=${project.id}&types=project_page&limit=1&offset=1001`);
  assert.equal(beyondOldLimit.status, 200);
  assert.deepEqual(beyondOldLimit.data.results, []);
});

test('Search API: rejects unauthenticated requests', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const client = createCookieClient(srv.baseUrl);
  assert.equal((await client('GET', '/api/search?q=anything')).status, 401);
});

test('Authorization matrix: owned tasks hide unreadable project metadata as detached', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = createCookieClient(srv.baseUrl);
  await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
  const bob = (await createLoggedInClient(srv, { username: 'bob', password: 'geheim' })).client;
  const project = (await alice('POST', '/api/projects', { name: 'Hidden project name' })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'owner' });
  const task = (await alice('POST', '/api/tasks', {
    title: 'Owned legacy task', note: '<p>orphanvisiblepolicy</p>', projectId: project.id,
  })).data;

  await srv.db.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, task.ownerId]);

  const direct = await alice('GET', `/api/tasks/${task.id}`);
  assert.equal(direct.status, 200);
  assert.equal(direct.data.projectId, null);
  const state = await alice('GET', '/api/state');
  assert.equal(state.data.tasks.find((item) => item.id === task.id).projectId, null);
  const search = await alice('GET', '/api/search?q=orphanvisiblepolicy');
  assert.equal(search.data.results[0].projectId, null);
  assert.equal(search.data.results[0].projectName, '');
  const scoped = await alice('GET', `/api/search?q=orphanvisiblepolicy&projectId=${project.id}`);
  assert.equal(scoped.data.counts.task, 0);
  assert.deepEqual(scoped.data.results, []);

  const sharedTask = await bob('GET', `/api/tasks/${task.id}`);
  assert.equal(sharedTask.data.projectId, project.id);
  assert.equal((await bob('GET', `/api/search?q=orphanvisiblepolicy`)).data.results[0].projectName, 'Hidden project name');
});

test('Authorization matrix: administrator search excludes another member project pages', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const admin = createCookieClient(srv.baseUrl);
  assert.equal((await admin('POST', '/api/auth/setup', { username: 'admin', password: 'secret' })).status, 201);
  const member = (await createLoggedInClient(srv, { username: 'member', password: 'secret' })).client;
  const project = (await member('POST', '/api/projects', { name: 'Search isolation project' })).data;
  await member('POST', `/api/projects/${project.id}/pages`, {
    title: 'Private page', content: '<p>admindisolationneedle</p>',
  });
  const visible = await member('GET', '/api/search?q=admindisolationneedle&types=project_page');
  assert.equal(visible.data.results.length, 1);
  const hidden = await admin('GET', '/api/search?q=admindisolationneedle&types=project_page');
  assert.equal(hidden.status, 200);
  assert.deepEqual(hidden.data.results, []);
  assert.equal(hidden.data.counts.project_page, 0);
});
