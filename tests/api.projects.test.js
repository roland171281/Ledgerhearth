'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { startTestServer, createCookieClient } = require('./helpers/test-server');
const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');
const { runMigrations, listMigrationFiles, migrationNumber } = require('../server/db/migrator');

test('Projects API: CRUD, assignment guard, completion guard and isolation', async () => {
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });

    // Create + validation.
    const created = await alice('POST', '/api/projects', { name: 'Umzug', color: '#AABBCC', description: '<p>Grundlage <b>reich</b></p>' });
    assert.equal(created.status, 201);
    assert.equal(created.data.description, '<p>Grundlage <b>reich</b></p>');
    assert.equal(created.data.status, 'active');
    assert.equal(created.data.color, '#aabbcc');
    assert.equal(created.data.openCount, 0);
    const pid = created.data.id;

    // Project journal: comments and a create/update history.
    const comment = await alice('POST', `/api/projects/${pid}/comments`, { text: 'Erste Notiz' });
    assert.equal(comment.status, 201);
    assert.equal(comment.data.text, 'Erste Notiz');
    const stateWithComment = await alice('GET', '/api/state');
    assert.equal(stateWithComment.data.projects.find((p) => p.id === pid).comments[0].text, 'Erste Notiz');
    const editedComment = await alice('PATCH', `/api/project-comments/${comment.data.id}`, { text: 'Bearbeitete Notiz' });
    assert.equal(editedComment.status, 200);
    assert.equal(editedComment.data.text, 'Bearbeitete Notiz');
    const createHistory = await alice('GET', `/api/projects/${pid}/history`);
    assert.equal(createHistory.status, 200);
    assert.equal(createHistory.data.history.length, 1);
    assert.ok(createHistory.data.history[0].changes.created);

    const dup = await alice('POST', '/api/projects', { name: 'umzug' });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, 'PROJECT_NAME_TAKEN');

    const empty = await alice('POST', '/api/projects', { name: '  ' });
    assert.equal(empty.status, 400);

    const badColor = await alice('POST', '/api/projects', { name: 'X', color: 'red' });
    assert.equal(badColor.status, 400);

    // Tasks: assign on create, keep on legacy patch (no projectId), clear with null.
    const t1 = await alice('POST', '/api/tasks', { title: 'Kisten packen', projectId: pid });
    assert.equal(t1.status, 201);
    assert.equal(t1.data.projectId, pid);

    const legacyPatch = await alice('PATCH', `/api/tasks/${t1.data.id}`, { title: 'Kisten packen (alt)' });
    assert.equal(legacyPatch.status, 200);
    assert.equal(legacyPatch.data.projectId, pid);

    // Open definition = done boolean (list stays 'inbox' when done).
    const done1 = await alice('PATCH', `/api/tasks/${t1.data.id}`, { done: true });
    assert.equal(done1.data.done, true);
    const t2 = await alice('POST', '/api/tasks', { title: 'Maler', projectId: pid });
    assert.equal(t2.status, 201);

    const list = await alice('GET', '/api/projects');
    assert.equal(list.status, 200);
    const mine = list.data.projects.find((p) => p.id === pid);
    assert.equal(mine.openCount, 1);
    assert.equal(mine.doneCount, 1);

    // State payload carries projects + per-task projectId (old clients ignore both).
    const state = await alice('GET', '/api/state');
    assert.equal(state.status, 200);
    assert.ok(Array.isArray(state.data.projects));
    assert.equal(state.data.tasks.find((t) => t.id === t2.data.id).projectId, pid);

    // Completion is blocked while open tasks exist.
    const blocked = await alice('POST', `/api/projects/${pid}/complete`, {});
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, 'PROJECT_HAS_OPEN_TASKS');
    assert.equal(blocked.data.openCount, 1);

    // Finish the last open task, then completion succeeds.
    await alice('PATCH', `/api/tasks/${t2.data.id}`, { done: true });
    const completed = await alice('POST', `/api/projects/${pid}/complete`, {});
    assert.equal(completed.status, 200);
    assert.equal(completed.data.status, 'completed');
    assert.ok(completed.data.completedAt);

    // No new assignments to a completed project; completing twice is invalid.
    const late = await alice('POST', '/api/tasks', { title: 'Zu spät', projectId: pid });
    assert.equal(late.status, 409);
    assert.equal(late.data.code, 'PROJECT_NOT_ACTIVE');
    const again = await alice('POST', `/api/projects/${pid}/complete`, {});
    assert.equal(again.status, 409);
    assert.equal(again.data.code, 'PROJECT_NOT_ACTIVE');

    // Reopen (clears completedAt), archive from active, reopen from archived.
    const reopened = await alice('POST', `/api/projects/${pid}/reopen`, {});
    assert.equal(reopened.status, 200);
    assert.equal(reopened.data.status, 'active');
    assert.equal(reopened.data.completedAt, null);

    const archived = await alice('POST', `/api/projects/${pid}/archive`, {});
    assert.equal(archived.status, 200);
    assert.equal(archived.data.status, 'archived');
    const assignArchived = await alice('PATCH', `/api/tasks/${t1.data.id}`, { projectId: pid });
    assert.equal(assignArchived.status, 409);
    assert.equal(assignArchived.data.code, 'PROJECT_NOT_ACTIVE');

    // Clearing works anytime ("Kein Projekt" is always allowed).
    const cleared = await alice('PATCH', `/api/tasks/${t1.data.id}`, { projectId: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.projectId, null);

    // Reopen name clash: archived "Umzug" vs new active "umzug" -> 409.
    const clash = await alice('POST', '/api/projects', { name: 'umzug' });
    assert.equal(clash.status, 201);
    const reopenClash = await alice('POST', `/api/projects/${pid}/reopen`, {});
    assert.equal(reopenClash.status, 409);
    assert.equal(reopenClash.data.code, 'PROJECT_NAME_TAKEN');
    await alice('DELETE', `/api/projects/${clash.data.id}`);

    const reopened2 = await alice('POST', `/api/projects/${pid}/reopen`, {});
    assert.equal(reopened2.status, 200);
    assert.equal(reopened2.data.status, 'active');

    // Rename + recolor.
    const renamed = await alice('PATCH', `/api/projects/${pid}`, { name: 'Umzug 2027', color: '#112233', description: '<p>Neue Grundlage</p>' });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.data.name, 'Umzug 2027');
    assert.equal(renamed.data.color, '#112233');
    assert.equal(renamed.data.description, '<p>Neue Grundlage</p>');
    const updatedHistory = await alice('GET', `/api/projects/${pid}/history`);
    assert.equal(updatedHistory.status, 200);
    assert.ok(updatedHistory.data.history.some((h) => h.changes.name && h.changes.name.new === 'Umzug 2027'));
    assert.ok(updatedHistory.data.history.some((h) => h.changes.status && h.changes.status.new === 'completed'));

    // The owner can delete a comment.
    const delComment = await alice('DELETE', `/api/project-comments/${comment.data.id}`);
    assert.equal(delComment.status, 200);

    // Tenant isolation: Bob cannot see or assign Alice's project.
    await srv.store.createUser({ username: 'bob', password: 'geheim' });
    const bob = createCookieClient(srv.baseUrl);
    await bob('POST', '/api/auth/login', { username: 'bob', password: 'geheim' });
    const bobGet = await bob('GET', `/api/projects/${pid}`);
    assert.equal(bobGet.status, 404);
    const bobList = await bob('GET', '/api/projects');
    assert.equal(bobList.data.projects.length, 0);
    const bobTask = await bob('POST', '/api/tasks', { title: 'Fremd' });
    const bobAssign = await bob('PATCH', `/api/tasks/${bobTask.data.id}`, { projectId: pid });
    assert.equal(bobAssign.status, 404);
    const bobComment = await bob('POST', `/api/projects/${pid}/comments`, { text: 'Fremd' });
    assert.equal(bobComment.status, 404);

    // Delete detaches tasks (FK SET NULL) and reports counts.
    const t3 = await alice('POST', '/api/tasks', { title: 'Noch was', projectId: pid });
    assert.equal(t3.status, 201);
    const del = await alice('DELETE', `/api/projects/${pid}`);
    assert.equal(del.status, 200);
    assert.equal(del.data.totalCount, 2); // t2 + t3 (t1 was cleared)
    const t2after = await alice('GET', `/api/tasks/${t2.data.id}`);
    assert.equal(t2after.data.projectId, null);
    assert.equal((await alice('GET', `/api/projects/${pid}`)).status, 404);
  } finally {
    await srv.close();
  }
});

test('Projects: snapshot/restore keeps projectId, legacy snapshots restore without one', async () => {
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });

    const project = (await alice('POST', '/api/projects', { name: 'Sanierung' })).data;
    const task = (await alice('POST', '/api/tasks', { title: 'Bad', projectId: project.id })).data;

    // Edit once so a revision with the current snapshot exists.
    await alice('PATCH', `/api/tasks/${task.id}`, { title: 'Bad renovieren' });
    const hist = await alice('GET', `/api/tasks/${task.id}/history`);
    assert.equal(hist.status, 200);
    const rev = hist.data.history[0];
    assert.equal(rev.snapshot.projectId, project.id);

    // Delete + restore from that revision: projectId survives the round-trip.
    await alice('DELETE', `/api/tasks/${task.id}`);
    const restored = await alice('POST', `/api/tasks/${task.id}/restore`, { rev: rev.rev });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.projectId, project.id);

    // Legacy snapshot without projectId (pre-009 history): strip the key
    // from the stored snapshot JSON, then restore — must yield NULL, not fail.
    const userId = (await srv.store.getUserByUsername('alice')).id;
    const legacyTask = await srv.store.createTask(userId, { title: 'Alt', projectId: project.id });
    await srv.store.updateTask(userId, legacyTask.id, { title: 'Alt bearbeitet' });
    const hist2 = await srv.store.getTaskHistory(userId, legacyTask.id);
    await srv.db.query(
      "UPDATE task_history SET snapshot = snapshot - 'projectId' WHERE user_id = $1 AND task_id = $2 AND rev = $3",
      [userId, legacyTask.id, hist2[0].rev]
    );
    await srv.store.restoreTaskRevision(userId, legacyTask.id, hist2[0].rev);
    const after = await srv.store.getTaskById(userId, legacyTask.id);
    assert.equal(after.projectId, null);
  } finally {
    await srv.close();
  }
});

test('Kompatibilität: Datenbank auf Schema 008 wird auf 012 migriert (Update-Pfad)', async () => {
  // Simulate an old installation: apply only migrations <= 008, seed data
  // the old way (no project_id anywhere), then boot the new migrator.
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  try {
    const migrationsDir = path.join(__dirname, '..', 'server', 'db', 'migrations');
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    for (const file of listMigrationFiles()) {
      if (migrationNumber(file) >= 9) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      const id = file.replace(/\.sql$/i, '');
      await db.transaction(async (tx) => {
        await tx.exec(sql); // multi-statement file, like the real migrator
        await tx.query('INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
      });
    }

    // Seed like the old app version did.
    await db.query(
      `INSERT INTO users (id, username, password_hash, created_at)
       VALUES ('u-old', 'alice', 'x', '2026-01-01T00:00:00Z')`
    );
    await db.query(
      `INSERT INTO tasks (id, user_id, title, list, done, created_at, priority)
       VALUES ('t-old', 'u-old', 'Bestandsaufgabe', 'inbox', FALSE, '2026-01-01T00:00:00Z', 3)`
    );

    // New app boots: migrator applies 009..012 on top of 008.
    await runMigrations({ transaction: db.transaction, query: (sql, params = []) => db.query(sql, params) });
    const applied = await db.query('SELECT id FROM schema_migrations ORDER BY id');
    assert.deepEqual(applied.rows.map((r) => r.id), [
      '001_init', '002_priority_invert', '003_user_locale', '004_user_prefs',
      '005_theme_unset', '006_user_admin', '007_user_font_size', '008_app_meta',
      '009_projects', '010_project_description', '011_project_journal', '012_project_sharing',
      '013_worklog_history',
      '014_project_time',
      '015_project_pages',
      '016_project_attachments',
      '017_project_document_format',
    ]);

    // Old-style writes (no project_id) still work; the column defaults to NULL.
    await db.query(
      `INSERT INTO tasks (id, user_id, title, list, done, created_at, priority)
       VALUES ('t-old2', 'u-old', 'Auch alt', 'backlog', FALSE, '2026-01-02T00:00:00Z', 5)`
    );
    const nullCheck = await db.query("SELECT project_id FROM tasks WHERE id = 't-old'");
    assert.equal(nullCheck.rows[0].project_id, null);

    // The new store code serves the migrated old data unchanged.
    const store = createStore(db);
    const state = await store.getState('u-old');
    assert.deepEqual(state.projects, []);
    assert.equal(state.tasks.length, 2);
    assert.equal(state.tasks.every((t) => t.projectId === null), true);

    // And the new feature works on the migrated database.
    const project = await store.createProject('u-old', { name: 'Nach dem Update' });
    const updated = await store.updateTask('u-old', 't-old', { projectId: project.id });
    assert.equal(updated.projectId, project.id);
  } finally {
    await db.close();
  }
});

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
    const carolMember = await alice('POST', `/api/projects/${project.id}/members`, { username: 'carol', role: 'viewer' });
    assert.equal(carolMember.status, 201);

    const bobClient = createCookieClient(srv.baseUrl);
    await bobClient('POST', '/api/auth/login', { username: 'bob', password: 'geheim' });
    const carolClient = createCookieClient(srv.baseUrl);
    await carolClient('POST', '/api/auth/login', { username: 'carol', password: 'geheim' });

    // Private tasks/day notes/tags of another user never leak through state.
    await alice('POST', '/api/tasks', { title: 'Nur Alice' });
    await alice('PUT', '/api/days/2026-12-16/notes', { notes: 'Privates Tagebuch' });
    const bobLeakState = await bobClient('GET', '/api/state');
    assert.equal(bobLeakState.data.tasks.some((t) => t.title === 'Nur Alice'), false);
    assert.equal(bobLeakState.data.days['2026-12-16']?.notes || '', '');

    const bobProjects = await bobClient('GET', '/api/projects');
    assert.equal(bobProjects.data.projects.find((p) => p.id === project.id).role, 'owner');
    const carolProjects = await carolClient('GET', '/api/projects');
    assert.equal(carolProjects.data.projects.find((p) => p.id === project.id).role, 'viewer');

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
    const daveClient = createCookieClient(srv.baseUrl);
    await daveClient('POST', '/api/auth/login', { username: 'dave', password: 'geheim' });
    assert.equal((await daveClient('GET', att.data.url)).status, 404);
    assert.equal((await daveClient('POST', '/api/days/2026-12-16/extras', { title: 'Nein', hours: 1, projectId: project.id })).status, 404);
    assert.equal((await daveClient('PATCH', `/api/extras/${viewerProjectTime.data.id}`, { projectId: project.id })).status, 404);
    assert.equal((await daveClient('DELETE', `/api/extras/${viewerProjectTime.data.id}`)).status, 404);

    // A viewer cannot become task owner.
    const transferToViewer = await alice('PATCH', `/api/tasks/${task.id}`, { ownerId: carol.id });
    assert.equal(transferToViewer.status, 400);
    await alice('PATCH', `/api/projects/${project.id}/members/${carol.id}`, { role: 'editor' });

    // Explicit owner transfer; no assigned_to.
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

    // Work logs stay with the worker after a personal task changes owner.
    const personal = (await bobClient('POST', '/api/tasks', { title: 'Persönliche Arbeit' })).data;
    assert.equal((await bobClient('PUT', `/api/tasks/${personal.id}/work/2026-12-15`, { hours: 2 })).status, 200);
    assert.equal((await bobClient('PATCH', `/api/tasks/${personal.id}`, { ownerId: carol.id })).status, 200);
    const bobState = (await bobClient('GET', '/api/state')).data;
    assert.equal(bobState.tasks.some((t) => t.id === personal.id), false);
    const historical = (bobState.days['2026-12-15']?.extras || []).find((x) => x.historical && x.taskId === personal.id);
    assert.ok(historical);
    assert.equal(historical.title, 'Persönliche Arbeit');
    assert.equal(historical.hours, 2);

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

test('Projects pages: optional, owner-managed and independent from description', async () => {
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

    // Reorder keeps positions and ignores foreign ids.
    const reordered = await alice('PATCH', `/api/projects/${project.id}/pages/order`, { ids: [p2.data.id, 'pg_foreign', p1.data.id] });
    assert.equal(reordered.status, 200);
    assert.deepEqual(reordered.data.pages.map((p) => p.title), ['Entscheidungen', 'Anforderungen']);
    assert.deepEqual(reordered.data.pages.map((p) => p.position), [0, 1]);

    // Members read; only owner writes. Non-members get 404 everywhere.
    assert.equal((await bob('GET', `/api/projects/${project.id}/pages`)).status, 200);
    assert.equal((await bob('POST', `/api/projects/${project.id}/pages`, { title: 'Nein' })).status, 403);
    assert.equal((await bob('PATCH', `/api/project-pages/${p1.data.id}`, { title: 'Nein' })).status, 403);
    assert.equal((await bob('DELETE', `/api/project-pages/${p1.data.id}`)).status, 403);
    assert.equal((await bob('PATCH', `/api/projects/${project.id}/pages/order`, { ids: [p1.data.id, p2.data.id] })).status, 403);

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

    // Deleting all pages leaves the description untouched (back to single text).
    assert.equal((await alice('DELETE', `/api/project-pages/${p1.data.id}`)).status, 200);
    assert.equal((await alice('DELETE', `/api/project-pages/${p2.data.id}`)).status, 200);
    const back = (await alice('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
    assert.deepEqual(back.pages, []);
    assert.equal(back.description, '<p>Basis neu</p>');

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
