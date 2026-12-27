'use strict';

/** Project sharing/pages API tests. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { startTestServer, createCookieClient } = require('./helpers/test-server');
const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');
const { runMigrations, listMigrationFiles, migrationNumber } = require('../server/db/migrator');


test('Projects sharing: owners, editors, viewers and explicit task owner transfer', async () => {
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
    const bob = (await srv.store.createUser({ username: 'bob', password: 'geheim', displayName: 'Bob' }));
    const carol = (await srv.store.createUser({ username: 'carol', password: 'geheim', displayName: 'Carol' }));
    await srv.store.createUser({ username: 'dave', password: 'geheim', displayName: 'Dave' });
    const project = (await alice('POST', '/api/projects', { name: 'Gemeinsam' })).data;

    const candidates = await alice('GET', `/api/projects/${project.id}/share-candidates`);
    assert.equal(candidates.status, 200);
    assert.ok(candidates.data.candidates.some((u) => u.username === 'bob'));
    assert.ok(!candidates.data.candidates.some((u) => u.username === 'alice'));

    const bobMember = await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'owner' });
    assert.equal(bobMember.status, 201);
    const invalidRole = await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'invalid' });
    assert.equal(invalidRole.status, 400);
    assert.equal(invalidRole.data.code, 'VALIDATION_ERROR');
    const duplicateMember = await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'editor' });
    assert.equal(duplicateMember.status, 409);
    assert.equal(duplicateMember.data.code, 'PROJECT_MEMBER_EXISTS');
    assert.equal((await alice('GET', `/api/projects/${project.id}/members`)).data.members.find((member) => member.id === bob.id).role, 'owner');
    const carolMember = await alice('POST', `/api/projects/${project.id}/members`, { username: 'carol', role: 'viewer' });
    assert.equal(carolMember.status, 201);

    const bobClient = createCookieClient(srv.baseUrl);
    await bobClient('POST', '/api/auth/login', { username: 'bob', password: 'geheim' });
    const carolClient = createCookieClient(srv.baseUrl);
    await carolClient('POST', '/api/auth/login', { username: 'carol', password: 'geheim' });

    // Private tasks/day notes/tags of another user never leak through state.
    const privateTask = (await alice('POST', '/api/tasks', { title: 'Nur Alice' })).data;
    await alice('PUT', '/api/days/2026-12-16/notes', { notes: 'Privates Tagebuch' });
    const bobLeakState = await bobClient('GET', '/api/state');
    assert.equal(bobLeakState.data.tasks.some((t) => t.title === 'Nur Alice'), false);
    assert.equal(bobLeakState.data.days['2026-12-16']?.notes || '', '');

    const bobProjects = await bobClient('GET', '/api/projects');
    assert.equal(bobProjects.data.projects.find((p) => p.id === project.id).role, 'owner');
    assert.deepEqual(bobProjects.data.projects.find((p) => p.id === project.id).capabilities, {
      read: true, readComments: true, readPages: true, editTasks: true, manage: true, updateDescription: true, writePages: true,
    });
    const carolProjects = await carolClient('GET', '/api/projects');
    assert.equal(carolProjects.data.projects.find((p) => p.id === project.id).role, 'viewer');
    assert.deepEqual(carolProjects.data.projects.find((p) => p.id === project.id).capabilities, {
      read: true, readComments: true, readPages: true, editTasks: false, manage: false, updateDescription: false, writePages: false,
    });

    // Creator keeps ownership of a task inside a shared project.
    const task = (await bobClient('POST', '/api/tasks', { title: 'Von Bob', projectId: project.id })).data;
    assert.equal(task.ownerId, bob.id);
    assert.equal((await alice('GET', '/api/state')).data.tasks.find((t) => t.id === task.id).ownerId, bob.id);
    await bobClient('PATCH', `/api/tasks/${task.id}`, { title: 'Von Bob geändert' });
    assert.equal((await alice('GET', '/api/state')).data.tasks.find((t) => t.id === task.id).title, 'Von Bob geändert');

    // Viewer cannot edit or assign.
    const viewerEdit = await carolClient('PATCH', `/api/tasks/${task.id}`, { title: 'Nein' });
    assert.equal(viewerEdit.status, 404);
    const viewerCreate = await carolClient('POST', '/api/tasks', { title: 'Nein', projectId: project.id });
    assert.equal(viewerCreate.status, 403);

    // Worklogs are personal time tracking; viewers may book time on project tasks.
    const viewerWork = await carolClient('PUT', `/api/tasks/${task.id}/work/2026-12-16`, { hours: 1 });
    assert.equal(viewerWork.status, 200);
    const viewerProjectTime = await carolClient('POST', '/api/days/2026-12-16/extras', { title: 'Viewer Meeting', hours: 1, projectId: project.id });
    assert.equal(viewerProjectTime.status, 201);
    assert.equal(viewerProjectTime.data.projectId, project.id);
    assert.equal((await carolClient('PATCH', `/api/tasks/${task.id}`, { title: 'Nein' })).status, 404);

    // Attachments can be scoped to a project and read by members, not outsiders.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=', 'base64').toString('base64');
    const att = await bobClient('POST', '/api/attachments', { mime: 'image/png', base64: png, filename: 'shared.png', projectId: project.id });
    assert.equal(att.status, 201);
    const aliceAtt = await alice('GET', att.data.url);
    assert.equal(aliceAtt.status, 200);
    await alice('PATCH', `/api/projects/${project.id}/members/${bob.id}`, { role: 'viewer' });
    assert.equal((await bobClient('PATCH', `/api/tasks/${task.id}`, { title: 'Eigene Aufgabe' })).status, 200);
    assert.equal((await bobClient('POST', '/api/attachments', {
      mime: 'image/png', base64: png, filename: 'viewer-project.png', projectId: project.id,
    })).status, 403, 'project viewers cannot upload arbitrary project attachments');
    const taskAttachment = await bobClient('POST', '/api/attachments', {
      mime: 'image/png', base64: png, filename: 'owned-task.png', projectId: project.id, taskId: task.id,
    });
    assert.equal(taskAttachment.status, 201, 'task owners can attach images to their own project tasks');
    assert.equal((await alice('GET', taskAttachment.data.url)).status, 200);
    const viewerTaskUpload = await carolClient('POST', '/api/attachments', {
      mime: 'image/png', base64: png, filename: 'viewer-task.png', projectId: project.id, taskId: task.id,
    });
    assert.equal(viewerTaskUpload.status, 403, 'project viewers cannot attach images to another member task');
    assert.equal(viewerTaskUpload.data.code, 'FORBIDDEN');
    const unreadableProject = await bobClient('POST', '/api/attachments', {
      mime: 'image/png', base64: png, filename: 'mismatched-project.png', projectId: 'wrong-project', taskId: task.id,
    });
    assert.equal(unreadableProject.status, 404, 'unreadable project IDs are concealed on task-bound attachment uploads');
    assert.equal(unreadableProject.data.code, 'NOT_FOUND');
    const mismatchProject = (await alice('POST', '/api/projects', { name: 'Anderes Projekt' })).data;
    assert.equal((await alice('POST', `/api/projects/${mismatchProject.id}/members`, {
      username: 'bob', role: 'editor',
    })).status, 201);
    const mismatch = await bobClient('POST', '/api/attachments', {
      mime: 'image/png', base64: png, filename: 'readable-mismatch.png',
      projectId: mismatchProject.id, taskId: task.id,
    });
    assert.equal(mismatch.status, 400);
    assert.equal(mismatch.data.code, 'VALIDATION_ERROR');
    const missingTask = await bobClient('POST', '/api/attachments', {
      mime: 'image/png', base64: png, filename: 'wrong-task.png', projectId: project.id, taskId: 'missing-task',
    });
    assert.equal(missingTask.status, 404, 'unknown task IDs are concealed on task-bound attachment uploads');
    assert.equal(missingTask.data.code, 'NOT_FOUND');
    const inaccessibleTask = await carolClient('POST', '/api/attachments', {
      mime: 'image/png', base64: png, filename: 'inaccessible-task.png', taskId: privateTask.id,
    });
    assert.equal(inaccessibleTask.status, 404, 'inaccessible task IDs are concealed like unknown task IDs');
    assert.equal(inaccessibleTask.data.code, 'NOT_FOUND');
    const deniedAttachments = await srv.db.query(
      'SELECT COUNT(*)::int AS count FROM attachments WHERE filename IN ($1, $2, $3, $4, $5)',
      ['viewer-task.png', 'mismatched-project.png', 'readable-mismatch.png', 'wrong-task.png', 'inaccessible-task.png']
    );
    assert.equal(deniedAttachments.rows[0].count, 0, 'denied and mismatched uploads do not persist attachment rows');
    await alice('PATCH', `/api/projects/${project.id}/members/${bob.id}`, { role: 'owner' });
    const daveClient = createCookieClient(srv.baseUrl);
    await daveClient('POST', '/api/auth/login', { username: 'dave', password: 'geheim' });
    assert.equal((await daveClient('GET', att.data.url)).status, 404);
    assert.equal((await daveClient('POST', '/api/days/2026-12-16/extras', { title: 'Nein', hours: 1, projectId: project.id })).status, 404);
    assert.equal((await daveClient('PATCH', `/api/extras/${viewerProjectTime.data.id}`, { projectId: project.id })).status, 404);
    assert.equal((await daveClient('DELETE', `/api/extras/${viewerProjectTime.data.id}`)).status, 404);

    // Active project viewers may become task owners.
    const transferToViewer = await alice('PATCH', `/api/tasks/${task.id}`, { ownerId: carol.id });
    assert.equal(transferToViewer.status, 200);
    assert.equal(transferToViewer.data.ownerId, carol.id);

    // Repeating the explicit transfer remains safe; no assigned_to field is exposed.
    const transferred = await alice('PATCH', `/api/tasks/${task.id}`, { ownerId: carol.id });
    assert.equal(transferred.status, 200);
    assert.equal(transferred.data.ownerId, carol.id);
    assert.deepEqual(Object.keys(transferred.data).sort(), ['id', 'ok', 'ownerId']);
    const carolEdit = await carolClient('PATCH', `/api/tasks/${task.id}`, { title: 'Von Carol' });
    assert.equal(carolEdit.status, 200);
    assert.equal((await alice('GET', '/api/state')).data.tasks.find((t) => t.id === task.id).ownerId, carol.id);

    // Restore is owner-only; Alice (project owner) cannot restore Bob's/Carol's task history.
    const restoreForeign = await alice('POST', `/api/tasks/${task.id}/restore`, { rev: 1 });
    assert.equal(restoreForeign.status, 404);

    // A member owning tasks cannot be removed silently.
    const blockedRemove = await alice('DELETE', `/api/projects/${project.id}/members/${carol.id}`);
    assert.equal(blockedRemove.status, 409);
    assert.equal(blockedRemove.data.code, 'PROJECT_MEMBER_HAS_TASKS');
    const invalidMemberRole = await alice('PATCH', `/api/projects/${project.id}/members/${bob.id}`, { role: 'invalid' });
    assert.equal(invalidMemberRole.status, 400);
    assert.equal(invalidMemberRole.data.code, 'VALIDATION_ERROR');
    assert.equal((await alice('GET', `/api/projects/${project.id}/members`)).data.members.find((member) => member.id === bob.id).role, 'owner');

    // New transfers cannot assign a detached task to an arbitrary user.
    const personal = (await bobClient('POST', '/api/tasks', { title: 'Persönliche Arbeit' })).data;
    assert.equal((await bobClient('PUT', `/api/tasks/${personal.id}/work/2026-12-15`, { hours: 2 })).status, 200);
    const detachedTransfer = await bobClient('PATCH', `/api/tasks/${personal.id}`, { ownerId: carol.id });
    assert.equal(detachedTransfer.status, 400);
    assert.equal(detachedTransfer.data.code, 'VALIDATION_ERROR');
    const bobState = (await bobClient('GET', '/api/state')).data;
    assert.equal(bobState.tasks.find((t) => t.id === personal.id).ownerId, bob.id);
    const personalLog = await srv.db.query('SELECT hours FROM work_logs WHERE task_id = $1 AND user_id = $2', [personal.id, bob.id]);
    assert.equal(Number(personalLog.rows[0].hours), 2);

    const aliceId = (await srv.store.getUserByUsername('alice')).id;
    // Restoring a shared task must not delete or absorb another worker's logs.
    const sharedTask = (await alice('POST', '/api/tasks', { title: 'Gemeinsame Aufgabe', projectId: project.id })).data;
    await bobClient('PUT', `/api/tasks/${sharedTask.id}/work/2026-12-17`, { hours: 1 });
    await alice('PUT', `/api/tasks/${sharedTask.id}/work/2026-12-17`, { hours: 2 });
    await alice('PATCH', `/api/tasks/${sharedTask.id}`, { title: 'Gemeinsame Aufgabe geändert' });
    const sharedHistory = await alice('GET', `/api/tasks/${sharedTask.id}/history`);
    const ownSnap = sharedHistory.data.history[0].snapshot;
    assert.deepEqual(ownSnap.workHours, { '2026-12-17': 2 });
    const bobHistory = await bobClient('GET', `/api/tasks/${sharedTask.id}/history`);
    assert.ok(bobHistory.data.history.every((h) => Object.values(h.snapshot.workHours || {}).every((v) => v <= 1)));
    const ownRev = sharedHistory.data.history[0].rev;
    await alice('POST', `/api/tasks/${sharedTask.id}/restore`, { rev: ownRev });
    const bobLogs = await srv.db.query('SELECT hours FROM work_logs WHERE task_id = $1 AND user_id = $2', [sharedTask.id, bob.id]);
    assert.equal(Number(bobLogs.rows[0].hours), 1);
    const aliceLogs = await srv.db.query('SELECT hours FROM work_logs WHERE task_id = $1 AND user_id = $2', [sharedTask.id, aliceId]);
    assert.equal(Number(aliceLogs.rows[0].hours), 2);

    // Project time is personal but can be linked to a shared project.
    const projectTime = await alice('POST', '/api/days/2026-12-16/extras', { title: 'Projekt-Meeting', hours: 2, projectId: project.id });
    assert.equal(projectTime.status, 201);
    assert.equal(projectTime.data.projectId, project.id);

    // Deleting a project keeps personal project-time extras (SET NULL).
    const disposable = (await alice('POST', '/api/projects', { name: 'Disposable' })).data;
    const disposableTime = await alice('POST', '/api/days/2026-12-16/extras', { title: 'Bleibt', hours: 1, projectId: disposable.id });
    await alice('DELETE', `/api/projects/${disposable.id}`);
    const keptExtra = (await alice('GET', '/api/state')).data.days['2026-12-16'].extras.find((x) => x.id === disposableTime.data.id);
    assert.ok(keptExtra);
    assert.equal(keptExtra.projectId, null);

    // Last owner protection: Bob demotes Alice, then cannot demote himself.
    assert.equal((await bobClient('PATCH', `/api/projects/${project.id}/members/${aliceId}`, { role: 'editor' })).status, 200);
    const demoteLast = await bobClient('PATCH', `/api/projects/${project.id}/members/${bob.id}`, { role: 'editor' });
    assert.equal(demoteLast.status, 409);
    assert.equal(demoteLast.data.code, 'PROJECT_LAST_OWNER');
  } finally {
    await srv.close();
  }
});

test('Projects pages: optional, editor-managed and independent from description', async () => {
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
    await srv.store.createUser({ username: 'bob', password: 'geheim', displayName: 'Bob' });
    await srv.store.createUser({ username: 'carol', password: 'geheim', displayName: 'Carol' });
    await srv.store.createUser({ username: 'dave', password: 'geheim', displayName: 'Dave' });

    const project = (await alice('POST', '/api/projects', { name: 'Mit Seiten', description: '<p>Basis</p>' })).data;
    assert.equal((await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'editor' })).status, 201);
    assert.equal((await alice('POST', `/api/projects/${project.id}/members`, { username: 'carol', role: 'viewer' })).status, 201);

    const login = async (username) => {
      const c = createCookieClient(srv.baseUrl);
      await c('POST', '/api/auth/login', { username, password: 'geheim' });
      return c;
    };
    const bob = await login('bob');
    const carol = await login('carol');
    const dave = await login('dave');

    // Opt-in: no pages means [] and the single description stays untouched.
    const empty = await alice('GET', `/api/projects/${project.id}/pages`);
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.data.pages, []);
    const initialState = (await alice('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
    assert.equal(initialState.description, '<p>Basis</p>');
    assert.deepEqual(initialState.pages, []);

    // Create two pages; description is never rewritten or copied.
    const p1 = await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Anforderungen', content: '<p>Seite 1</p>' });
    assert.equal(p1.status, 201);
    assert.equal(p1.data.title, 'Anforderungen');
    assert.equal(p1.data.content, '<p>Seite 1</p>');
    assert.equal(p1.data.position, 0);
    const p2 = await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Entscheidungen', content: '<p>Seite 2</p>' });
    assert.equal(p2.status, 201);
    assert.equal(p2.data.position, 1);

    const stateWithPages = (await alice('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
    assert.equal(stateWithPages.description, '<p>Basis</p>');
    assert.deepEqual(stateWithPages.pages.map((p) => p.title), ['Anforderungen', 'Entscheidungen']);
    assert.equal(stateWithPages.pages[0].content, '<p>Seite 1</p>');

    // Editing a page and editing the description never overwrite each other.
    const edited = await alice('PATCH', `/api/project-pages/${p1.data.id}`, { content: '<p>Seite 1 neu</p>' });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.content, '<p>Seite 1 neu</p>');
    const descEdited = await alice('PATCH', `/api/projects/${project.id}`, { description: '<p>Basis neu</p>' });
    assert.equal(descEdited.status, 200);
    const afterBoth = (await alice('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
    assert.equal(afterBoth.description, '<p>Basis neu</p>');
    assert.equal(afterBoth.pages.find((p) => p.id === p1.data.id).content, '<p>Seite 1 neu</p>');

    // Reorder applies the requested page order.
    const reordered = await alice('PATCH', `/api/projects/${project.id}/pages/order`, { ids: [p2.data.id, p1.data.id] });
    assert.equal(reordered.status, 200);
    assert.deepEqual(reordered.data.pages.map((p) => p.title), ['Entscheidungen', 'Anforderungen']);
    assert.deepEqual(reordered.data.pages.map((p) => p.position), [0, 1]);

    // Editors can update descriptions and pages, but not owner-only metadata.
    assert.equal((await bob('GET', `/api/projects/${project.id}/pages`)).status, 200);
    const editorDescription = await bob('PATCH', `/api/projects/${project.id}`, { description: '<p>Editor description</p>' });
    assert.equal(editorDescription.status, 200);
    assert.equal(editorDescription.data.description, '<p>Editor description</p>');
    const indexedDescription = await alice('GET', '/api/search?q=Editor&types=project');
    assert.equal(indexedDescription.data.results[0].id, project.id);
    const mixedEditorPatch = await bob('PATCH', `/api/projects/${project.id}`, {
      description: '<p>Must roll back</p>', name: 'Editor rename',
    });
    assert.equal(mixedEditorPatch.status, 403);
    assert.equal((await alice('GET', `/api/projects/${project.id}`)).data.description, '<p>Editor description</p>');
    const deniedOwnerField = await bob('PATCH', `/api/projects/${project.id}`, { name: 'Editor rename' });
    assert.equal(deniedOwnerField.status, 403);
    assert.equal(deniedOwnerField.data.code, 'PROJECT_FORBIDDEN');
    assert.equal((await alice('GET', `/api/projects/${project.id}`)).data.name, 'Mit Seiten');
    const editorPage = await bob('POST', `/api/projects/${project.id}/pages`, { title: 'Editor page' });
    assert.equal(editorPage.status, 201);
    const editorPageUpdate = await bob('PATCH', `/api/project-pages/${editorPage.data.id}`, { title: 'Editor page updated' });
    assert.equal(editorPageUpdate.status, 200);
    assert.equal(editorPageUpdate.data.title, 'Editor page updated');
    assert.equal((await bob('PATCH', `/api/projects/${project.id}/pages/order`, { ids: [editorPage.data.id, p1.data.id, p2.data.id] })).status, 200);
    assert.equal((await bob('DELETE', `/api/project-pages/${editorPage.data.id}`)).status, 200);

    // Viewers remain read-only; non-members get 404 everywhere.

    assert.equal((await carol('GET', `/api/projects/${project.id}/pages`)).status, 200);
    assert.equal((await carol('POST', `/api/projects/${project.id}/pages`, { title: 'Nein' })).status, 403);
    assert.equal((await carol('PATCH', `/api/project-pages/${p1.data.id}`, { title: 'Nein' })).status, 403);
    assert.equal((await carol('DELETE', `/api/project-pages/${p1.data.id}`)).status, 403);
    const carolState = (await carol('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
    assert.equal(carolState.pages.length, 2);

    assert.equal((await dave('GET', `/api/projects/${project.id}/pages`)).status, 404);
    assert.equal((await dave('POST', `/api/projects/${project.id}/pages`, { title: 'Nein' })).status, 404);
    assert.equal((await dave('PATCH', `/api/project-pages/${p1.data.id}`, { title: 'Nein' })).status, 404);
    assert.equal((await dave('DELETE', `/api/project-pages/${p1.data.id}`)).status, 404);
    assert.equal((await dave('GET', '/api/state')).data.projects.some((p) => p.id === project.id), false);

    // Page metadata shows up in project history; content-only edits do not add noise.
    const hist = await alice('GET', `/api/projects/${project.id}/history`);
    assert.equal(hist.status, 200);
    assert.ok(hist.data.history.some((h) => h.changes.pages));
    assert.ok(hist.data.history.some((h) => h.changes.description?.new === '<p>Editor description</p>'));

    // Deleting all pages leaves the description untouched (back to single text).
    assert.equal((await alice('DELETE', `/api/project-pages/${p1.data.id}`)).status, 200);
    assert.equal((await alice('DELETE', `/api/project-pages/${p2.data.id}`)).status, 200);
    const back = (await alice('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
    assert.deepEqual(back.pages, []);
    assert.equal(back.description, '<p>Editor description</p>');

    // Project deletion cascades to pages.
    const cascadeProject = (await alice('POST', '/api/projects', { name: 'Cascade' })).data;
    await alice('POST', `/api/projects/${cascadeProject.id}/pages`, { title: 'Weg', content: '<p>x</p>' });
    assert.equal((await alice('DELETE', `/api/projects/${cascadeProject.id}`)).status, 200);
    const leftovers = await srv.db.query('SELECT COUNT(*)::int AS n FROM project_pages WHERE project_id = $1', [cascadeProject.id]);
    assert.equal(leftovers.rows[0].n, 0);
  } finally {
    await srv.close();
  }
});

test('Projects sharing: revoked member loses task, page, attachment and mutation access', async () => {
  const srv = await startTestServer();
  try {
    const owner = createCookieClient(srv.baseUrl);
    await owner('POST', '/api/auth/setup', { username: 'owner', password: 'secret' });
    const bob = await srv.store.createUser({ username: 'revoked', password: 'secret' });
    await srv.store.createUser({ username: 'remaining', password: 'secret' });
    const revoked = createCookieClient(srv.baseUrl);
    const remaining = createCookieClient(srv.baseUrl);
    await revoked('POST', '/api/auth/login', { username: 'revoked', password: 'secret' });
    await remaining('POST', '/api/auth/login', { username: 'remaining', password: 'secret' });
    const project = (await owner('POST', '/api/projects', { name: 'Revocation' })).data;
    await owner('POST', `/api/projects/${project.id}/members`, { username: 'revoked', role: 'editor' });
    await owner('POST', `/api/projects/${project.id}/members`, { username: 'remaining', role: 'viewer' });
    const task = (await owner('POST', '/api/tasks', { title: 'Shared task', projectId: project.id })).data;
    const page = (await owner('POST', `/api/projects/${project.id}/pages`, { title: 'Shared page', content: '<p>Visible</p>' })).data;
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=';
    const attachment = (await owner('POST', '/api/attachments', {
      mime: 'image/png', base64: png, filename: 'shared.png', projectId: project.id,
    })).data;
    const taskAttachment = (await owner('POST', '/api/attachments', {
      mime: 'image/png', base64: png, filename: 'shared-task.png', projectId: project.id, taskId: task.id,
    })).data;

    assert.equal((await revoked('GET', `/api/tasks/${task.id}`)).status, 200);
    assert.equal((await revoked('GET', `/api/project-pages/${page.id}`)).status, 200);
    assert.equal((await revoked('GET', attachment.url)).status, 200);
    assert.equal((await revoked('GET', taskAttachment.url)).status, 200);
    assert.equal((await owner('DELETE', `/api/projects/${project.id}/members/${bob.id}`)).status, 200);

    assert.equal((await revoked('GET', '/api/state')).data.projects.some((item) => item.id === project.id), false);
    assert.equal((await revoked('GET', `/api/tasks/${task.id}`)).status, 404);
    assert.equal((await revoked('PATCH', `/api/tasks/${task.id}`, { title: 'Forbidden' })).status, 404);
    assert.equal((await revoked('GET', `/api/project-pages/${page.id}`)).status, 404);
    assert.equal((await revoked('PATCH', `/api/project-pages/${page.id}`, { content: '<p>Forbidden</p>' })).status, 404);
    assert.equal((await revoked('GET', attachment.url)).status, 404);
    assert.equal((await revoked('GET', taskAttachment.url)).status, 404);
    assert.equal((await remaining('GET', `/api/tasks/${task.id}`)).status, 200);
    assert.equal((await remaining('GET', `/api/project-pages/${page.id}`)).status, 200);
    assert.equal((await remaining('GET', attachment.url)).status, 200);
    assert.equal((await remaining('GET', taskAttachment.url)).status, 200);
    assert.equal((await owner('DELETE', `/api/tasks/${task.id}`)).status, 200);
    assert.equal((await owner('GET', taskAttachment.url)).status, 200, 'the current delete actor can preview a task attachment in trash');
    assert.equal((await revoked('GET', taskAttachment.url)).status, 404);
    assert.equal((await remaining('GET', taskAttachment.url)).status, 404);
  } finally {
    await srv.close();
  }
});
