'use strict';

/** API integration tests for typed internal links and backlinks. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient, createLoggedInClient } = require('./helpers/test-server');

async function setupUsers(srv) {
  const alice = createCookieClient(srv.baseUrl);
  assert.equal((await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' })).status, 201);
  const bob = await createLoggedInClient(srv, { username: 'bob', password: 'geheim' });
  const dave = await createLoggedInClient(srv, { username: 'dave', password: 'geheim' });
  return { alice, bob: bob.client, dave: dave.client };
}

async function restoreDeleted(client, taskId) {
  const trash = await client('GET', '/api/trash');
  const entry = trash.data.deleted.find((item) => item.taskId === taskId);
  assert.ok(entry, `missing trash entry for ${taskId}`);
  return client('POST', `/api/tasks/${taskId}/restore`, { rev: entry.rev });
}

test('Links API: internal targets, forward links, backlinks and ACL filtering', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const { alice, bob, dave } = await setupUsers(srv);

  const personal = (await alice('POST', '/api/tasks', { title: 'Persönliches Ziel' })).data;
  const project = (await alice('POST', '/api/projects', { name: 'Geteiltes Projekt' })).data;
  const page = (await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Wissensseite', content: '<p>Inhalt</p>' })).data;
  assert.equal((await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'editor' })).status, 201);

  const note = `<p><a href="#task-${personal.id}" data-task-id="${personal.id}">Aufgabe</a> ` +
    `<a href="#project-${project.id}" data-project-id="${project.id}">Projekt</a> ` +
    `<a href="#page-${page.id}" data-page-id="${page.id}">Seite</a></p>`;
  const source = await alice('POST', '/api/tasks', { title: 'Quelle', note });
  assert.equal(source.status, 201);

  const forward = await alice('GET', `/api/links?fromType=task&fromId=${source.data.id}`);
  assert.equal(forward.status, 200);
  assert.deepEqual(new Set(forward.data.links.map((link) => link.toType)), new Set(['task', 'project', 'project_page']));

  for (const [type, id] of [['task', personal.id], ['project', project.id], ['project_page', page.id]]) {
    const backlinks = await alice('GET', `/api/links/backlinks?toType=${type}&toId=${id}`);
    assert.equal(backlinks.status, 200);
    assert.equal(backlinks.data.links.length, 1);
    assert.equal(backlinks.data.links[0].source.id, source.data.id);
    assert.equal(backlinks.data.links[0].source.title, 'Quelle');
    assert.match(backlinks.data.links[0].source.excerpt, /Aufgabe Projekt Seite/);
  }

  const resolved = await alice('GET', `/api/link-targets/resolve?type=project_page&id=${page.id}`);
  assert.equal(resolved.status, 200);
  assert.equal(resolved.data.target.projectId, project.id);
  assert.equal((await dave('GET', `/api/link-targets/resolve?type=project_page&id=${page.id}`)).status, 404);

  const targets = await bob('GET', '/api/link-targets?q=&types=task,project,project_page&limit=50');
  assert.equal(targets.status, 200);
  assert.ok(targets.data.targets.some((target) => target.id === project.id));
  assert.ok(targets.data.targets.some((target) => target.id === page.id));
  assert.ok(!targets.data.targets.some((target) => target.id === personal.id), 'private task leaked');
  assert.ok(!targets.data.targets.some((target) => target.id === source.data.id), 'private source leaked');

  const daveTargets = await dave('GET', '/api/link-targets?types=project,project_page');
  assert.equal(daveTargets.data.targets.length, 0);
  assert.equal((await dave('GET', `/api/links/backlinks?toType=project&toId=${project.id}`)).status, 404);
  const forbidden = await bob('POST', '/api/tasks', {
    title: 'Unerlaubter Link',
    note: `<p><a href="#task-${personal.id}">privat</a></p>`,
  });
  assert.equal(forbidden.status, 404);

  // Bob may link readable shared objects from his own personal task.
  const bobSource = await bob('POST', '/api/tasks', {
    title: 'Bob Quelle',
    note: `<p><a href="#page-${page.id}">Seite</a></p>`,
  });
  assert.equal(bobSource.status, 201);
  const aliceBacklinks = await alice('GET', `/api/links/backlinks?toType=project_page&toId=${page.id}`);
  assert.equal(aliceBacklinks.data.links.length, 1, 'Bob private source must not leak to Alice');
  const bobBacklinks = await bob('GET', `/api/links/backlinks?toType=project_page&toId=${page.id}`);
  assert.equal(bobBacklinks.data.links.length, 1);
  assert.equal(bobBacklinks.data.links[0].source.id, bobSource.data.id);

  // Removing a source cleans its outgoing index rows.
  assert.equal((await bob('DELETE', `/api/tasks/${bobSource.data.id}`)).status, 200);
  const afterDelete = await bob('GET', `/api/links/backlinks?toType=project_page&toId=${page.id}`);
  assert.equal(afterDelete.data.links.length, 0);

  // Restoring a target rebuilds incoming links; restoring a source rebuilds
  // its outgoing links, both from the unchanged rich-text content.
  const restoreTarget = (await alice('POST', '/api/tasks', { title: 'Restore Ziel' })).data;
  const restoreSource = (await alice('POST', '/api/tasks', {
    title: 'Restore Quelle',
    note: `<p><a href="#task-${restoreTarget.id}">Ziel</a></p>`,
  })).data;
  assert.equal((await alice('DELETE', `/api/tasks/${restoreTarget.id}`)).status, 200);
  assert.equal((await restoreDeleted(alice, restoreTarget.id)).status, 200);
  let restoredLinks = await alice('GET', `/api/links/backlinks?toType=task&toId=${restoreTarget.id}`);
  assert.equal(restoredLinks.data.links.length, 1);
  assert.equal(restoredLinks.data.links[0].source.id, restoreSource.id);
  assert.equal((await alice('DELETE', `/api/tasks/${restoreSource.id}`)).status, 200);
  assert.equal((await restoreDeleted(alice, restoreSource.id)).status, 200);
  restoredLinks = await alice('GET', `/api/links/backlinks?toType=task&toId=${restoreTarget.id}`);
  assert.equal(restoredLinks.data.links.length, 1);
  assert.equal(restoredLinks.data.links[0].source.id, restoreSource.id);

  // Project descriptions use the same synchronized source path.
  const descriptionTarget = (await alice('POST', '/api/tasks', { title: 'Beschreibungsziel' })).data;
  const description = `<p><a href="#task-${descriptionTarget.id}" data-task-id="${descriptionTarget.id}">Ziel</a></p>`;
  const described = await alice('POST', '/api/projects', { name: 'Beschreibung', description });
  assert.equal(described.status, 201);
  let descriptionLinks = await alice('GET', `/api/links/backlinks?toType=task&toId=${descriptionTarget.id}`);
  assert.equal(descriptionLinks.data.links.length, 1);
  assert.equal(descriptionLinks.data.links[0].source.type, 'project');
  assert.equal(descriptionLinks.data.links[0].source.id, described.data.id);
  assert.equal((await alice('PATCH', `/api/projects/${described.data.id}`, { description: '<p>Ohne Link</p>' })).status, 200);
  descriptionLinks = await alice('GET', `/api/links/backlinks?toType=task&toId=${descriptionTarget.id}`);
  assert.equal(descriptionLinks.data.links.length, 0);
  const rejectedDescription = await alice('PATCH', `/api/projects/${described.data.id}`, {
    description: '<p><a href="#task-does-not-exist">fehlt</a></p>',
  });
  assert.equal(rejectedDescription.status, 404);
  const unchangedDescription = await alice('GET', `/api/projects/${described.data.id}`);
  assert.equal(unchangedDescription.data.description, '<p>Ohne Link</p>');
});

test('Authorization matrix: link targets hide unreadable project metadata from task owners', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const { alice, bob } = await setupUsers(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Hidden link project' })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'owner' });
  const task = (await alice('POST', '/api/tasks', {
    title: 'Orphan link target', projectId: project.id,
  })).data;
  const source = (await alice('POST', '/api/tasks', {
    title: 'Orphan link source', note: `<p><a href="#task-${task.id}">target</a></p>`,
  })).data;
  await srv.db.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, task.ownerId]);

  const resolved = await alice('GET', `/api/link-targets/resolve?type=task&id=${task.id}`);
  assert.equal(resolved.data.target.projectId, null);
  assert.equal(resolved.data.target.projectName, '');
  const targets = await alice('GET', `/api/link-targets?types=task&q=Orphan%20link%20target`);
  const target = targets.data.targets.find((item) => item.id === task.id);
  assert.equal(target.projectId, null);
  assert.equal(target.projectName, '');
  const forward = await alice('GET', `/api/links?fromType=task&fromId=${source.id}`);
  assert.equal(forward.data.links[0].target.projectId, null);
  assert.equal(forward.data.links[0].target.projectName, '');

  const memberTarget = await bob('GET', `/api/link-targets/resolve?type=task&id=${task.id}`);
  assert.equal(memberTarget.data.target.projectId, project.id);
  assert.equal(memberTarget.data.target.projectName, 'Hidden link project');
});

test('Authorization matrix: administrator cannot resolve or backlink private project pages', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const { alice, bob } = await setupUsers(srv);
  const project = (await bob('POST', '/api/projects', { name: 'Private link project' })).data;
  const page = (await bob('POST', `/api/projects/${project.id}/pages`, {
    title: 'Private link page', content: '<p>Private content</p>',
  })).data;
  const source = (await bob('POST', '/api/tasks', {
    title: 'Private link source', note: `<p><a href="#page-${page.id}">Private page</a></p>`,
  })).data;
  const ownerTarget = await bob('GET', `/api/link-targets/resolve?type=project_page&id=${page.id}`);
  assert.equal(ownerTarget.status, 200);
  assert.equal(ownerTarget.data.target.id, page.id);
  const ownerForward = await bob('GET', `/api/links?fromType=task&fromId=${source.id}`);
  assert.equal(ownerForward.status, 200);
  assert.equal(ownerForward.data.links.length, 1);
  assert.equal(ownerForward.data.links[0].target.id, page.id);
  const ownerBacklinks = await bob('GET', `/api/links/backlinks?toType=project_page&toId=${page.id}`);
  assert.equal(ownerBacklinks.status, 200);
  assert.equal(ownerBacklinks.data.links.length, 1);
  assert.equal(ownerBacklinks.data.links[0].source.id, source.id);
  const adminTarget = await alice('GET', `/api/link-targets/resolve?type=project_page&id=${page.id}`);
  assert.equal(adminTarget.status, 404);
  assert.equal(adminTarget.data.code, 'NOT_FOUND');
  const targets = await alice('GET', '/api/link-targets?types=project,project_page');
  assert.equal(targets.status, 200);
  assert.deepEqual(targets.data.targets, []);
  const backlinks = await alice('GET', `/api/links/backlinks?toType=project_page&toId=${page.id}`);
  assert.equal(backlinks.status, 404);
  assert.equal(backlinks.data.code, 'NOT_FOUND');
  const forward = await alice('GET', `/api/links?fromType=task&fromId=${source.id}`);
  assert.equal(forward.status, 404);
  assert.equal(forward.data.code, 'NOT_FOUND');
});

test('Links API: revoked targets, cleanup and idempotent backfill', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const { alice, bob } = await setupUsers(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Rechte' })).data;
  const page = (await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Seite A', content: '' })).data;
  const otherPage = (await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Seite B', content: '' })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'viewer' });
  const bobId = (await bob('GET', '/api/auth/session')).data.user.id;

  const source = await bob('POST', '/api/tasks', {
    title: 'Bestehender Link',
    note: `<p><a href="#page-${page.id}">A</a></p>`,
  });
  assert.equal(source.status, 201);
  await alice('DELETE', `/api/projects/${project.id}/members/${bobId}`);

  // Existing but now invisible targets do not block unrelated edits.
  const edited = await bob('PATCH', `/api/tasks/${source.data.id}`, {
    note: `<p><a href="#page-${page.id}">A</a> unverändert</p>`,
  });
  assert.equal(edited.status, 200);
  assert.match(edited.data.note, /unverändert/);
  assert.equal((await bob('GET', `/api/links/backlinks?toType=project_page&toId=${page.id}`)).status, 404);

  // A newly added invisible target is rejected atomically.
  const rejected = await bob('PATCH', `/api/tasks/${source.data.id}`, {
    note: `<p><a href="#page-${page.id}">A</a> <a href="#page-${otherPage.id}">B</a></p>`,
  });
  assert.equal(rejected.status, 404);
  const unchanged = await bob('GET', `/api/tasks/${source.data.id}`);
  assert.ok(!unchanged.data.note.includes(otherPage.id));

  // Backfill picks up legacy writes and is idempotent.
  await srv.db.query('UPDATE tasks SET note = $1 WHERE id = $2', [
    `<p>Legacy <a href="#page-${page.id}">A</a></p>`, source.data.id,
  ]);
  const first = await srv.store.backfillLinks();
  const count1 = await srv.db.query('SELECT COUNT(*)::int AS n FROM links');
  const ids1 = await srv.db.query('SELECT id FROM links ORDER BY id');
  const second = await srv.store.backfillLinks();
  const count2 = await srv.db.query('SELECT COUNT(*)::int AS n FROM links');
  const ids2 = await srv.db.query('SELECT id FROM links ORDER BY id');
  assert.equal(first.links, second.links);
  assert.equal(count1.rows[0].n, count2.rows[0].n);
  assert.deepEqual(ids2.rows, ids1.rows, 'backfill must preserve existing link IDs');

  // Deleting a target project also cleans links owned by its cascading pages.
  await alice('DELETE', `/api/projects/${project.id}`);
  const remaining = await srv.db.query('SELECT COUNT(*)::int AS n FROM links WHERE to_id = $1 OR from_id = $2', [project.id, project.id]);
  assert.equal(remaining.rows[0].n, 0);
  const pageLinks = await srv.db.query('SELECT COUNT(*)::int AS n FROM links WHERE to_id = $1 OR from_id = $2', [page.id, page.id]);
  assert.equal(pageLinks.rows[0].n, 0);
});
