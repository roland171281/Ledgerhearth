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
    assert.equal(assignArchived.status, 200);
    assert.equal(assignArchived.data.projectId, pid);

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

test('Projects: trash restore retains projectId and live restore ignores snapshot projectId', async () => {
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

    // Trash restore uses its current delete record and preserves projectId.
    await alice('DELETE', `/api/tasks/${task.id}`);
    const trash = await alice('GET', '/api/trash');
    const deletion = trash.data.deleted.find((entry) => entry.taskId === task.id);
    assert.ok(deletion?.historyId);
    const restored = await alice('POST', `/api/tasks/${task.id}/restore`, { historyId: deletion.historyId });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.projectId, project.id);

    // Legacy snapshot without projectId cannot change a live task association.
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
    assert.equal(after.projectId, project.id);
  } finally {
    await srv.close();
  }
});

test('Kompatibilität: Datenbank auf Schema 008 wird bis zum aktuellen Schema migriert', async () => {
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

    // New app boots: migrator applies every newer migration on top of 008.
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
      '018_typed_links',
      '019_search_documents',
      '020_task_history_order',
      '021_task_attachment_lifecycle',
      '022_attachment_url_rotation',
      '023_task_scoped_labels',
      '024_project_description_attachments',
      '025_attachment_image_dimensions',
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
