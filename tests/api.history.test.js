'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient, createLoggedInClient } = require('./helpers/test-server');

test('History/Trash: Revisionen, Koaleszenz, Restore und Papierkorb', async () => {
  // History is the safety net before refactoring: every revision must remain reconstructible.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });

    const created = await alice('POST', '/api/tasks', { title: 'V1', list: 'inbox', priority: 3, tags: ['A'] });
    const taskId = created.data.id;

    // Two quick text changes => coalesced into one update revision (no typing spam).
    await alice('PATCH', `/api/tasks/${taskId}`, { title: 'V2' });
    await alice('PATCH', `/api/tasks/${taskId}`, { title: 'V3' });

    // Structural change (list/priority) creates its own revision.
    await alice('PATCH', `/api/tasks/${taskId}`, { list: 'working', prevList: 'inbox', priority: 1, note: '<p>x</p>' });

    const hist = await alice('GET', `/api/tasks/${taskId}/history`);
    assert.equal(hist.status, 200);
    const revs = hist.data.history.map((h) => h.rev);
    assert.deepEqual(revs, [...revs].sort((a, b) => b - a)); // neueste zuerst
    const rev2 = hist.data.history.find((h) => h.rev === 2);
    assert.ok(rev2);
    assert.equal(rev2.changes.title.old, 'V1');
    assert.equal(rev2.changes.title.new, 'V3');

    // Restore to rev 2 brings old fields back (list/priority restored).
    const restored = await alice('POST', `/api/tasks/${taskId}/restore`, { rev: 2 });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.title, 'V3');
    assert.equal(restored.data.list, 'inbox');
    assert.equal(restored.data.priority, 3);
    const missingSelector = await alice('POST', `/api/tasks/${taskId}/restore`, {});
    assert.equal(missingSelector.status, 400);
    assert.equal(missingSelector.data.code, 'VALIDATION_ERROR');
    const ambiguousSelector = await alice('POST', `/api/tasks/${taskId}/restore`, { rev: 2, historyId: rev2.id });
    assert.equal(ambiguousSelector.status, 400);
    assert.equal(ambiguousSelector.data.code, 'VALIDATION_ERROR');

    // Restore itself creates a new revision (audit trail stays complete).
    const histAfterRestore = await alice('GET', `/api/tasks/${taskId}/history`);
    const newest = histAfterRestore.data.history[0];
    assert.equal(newest.action, 'restore');

    // Delete -> lands in the trash and can be restored.
    const del = await alice('DELETE', `/api/tasks/${taskId}`);
    assert.equal(del.status, 200);
    const trash = await alice('GET', '/api/trash');
    assert.equal(trash.status, 200);
    assert.equal(trash.data.deleted.length, 1);
    assert.equal(trash.data.deleted[0].taskId, taskId);
    const staleRestore = await alice('POST', `/api/tasks/${taskId}/restore`, { rev: rev2.rev });
    assert.equal(staleRestore.status, 404);

    const restoreDeleted = await alice('POST', `/api/tasks/${taskId}/restore`, { rev: trash.data.deleted[0].rev });
    assert.equal(restoreDeleted.status, 200);
    assert.equal(restoreDeleted.data.id, taskId);

    // Task is back.
    const got = await alice('GET', `/api/tasks/${taskId}`);
    assert.equal(got.status, 200);

    const recycled = await alice('POST', '/api/tasks', { title: 'Reused lifecycle' });
    await alice('DELETE', `/api/tasks/${recycled.data.id}`);
    const currentDelete = (await alice('GET', '/api/trash')).data.deleted
      .find((entry) => entry.taskId === recycled.data.id);
    assert.ok(currentDelete?.historyId);
    const aliceId = (await srv.store.getUserByUsername('alice')).id;
    await srv.db.query(
      `INSERT INTO task_history (id, user_id, task_id, rev, changed_at, actor, action, changes, snapshot)
       VALUES ($1, $2, $3, $4, $5, 'test', 'create', $6::jsonb, $7::jsonb)`,
      ['h_later_lifecycle', aliceId, recycled.data.id, currentDelete.rev + 1,
        new Date().toISOString(), JSON.stringify({ created: { old: null, new: 'Reused lifecycle' } }), '{}']
    );
    const trashAfterReuse = await alice('GET', '/api/trash');
    assert.equal(trashAfterReuse.data.deleted.some((entry) => entry.taskId === recycled.data.id), false);
    assert.equal((await alice('POST', `/api/tasks/${recycled.data.id}/restore`, {
      historyId: currentDelete.historyId,
    })).status, 404);
    await srv.db.query(
      `INSERT INTO task_history (id, user_id, task_id, rev, changed_at, actor, action, changes, snapshot)
       VALUES ('h_legacy_trash', $1, 'legacy_trash_task', 1, $2, 'legacy', 'delete', $3::jsonb, $4::jsonb)`,
      [aliceId, new Date().toISOString(), JSON.stringify({ deleted: { old: 'Legacy', new: null } }), '{}']
    );
    const trashWithoutProvenance = await alice('GET', '/api/trash');
    const legacyEntry = trashWithoutProvenance.data.deleted.find((entry) => entry.taskId === 'legacy_trash_task');
    assert.equal(legacyEntry?.restoreEligible, false);
    assert.equal((await alice('POST', '/api/tasks/legacy_trash_task/restore', {
      historyId: legacyEntry.historyId,
    })).status, 404);

    const concurrent = await alice('POST', '/api/tasks', { title: 'Concurrent trash restore' });
    await alice('DELETE', `/api/tasks/${concurrent.data.id}`);
    const concurrentDelete = (await alice('GET', '/api/trash')).data.deleted
      .find((entry) => entry.taskId === concurrent.data.id);
    const concurrentRestores = await Promise.all([
      alice('POST', `/api/tasks/${concurrent.data.id}/restore`, { historyId: concurrentDelete.historyId }),
      alice('POST', `/api/tasks/${concurrent.data.id}/restore`, { historyId: concurrentDelete.historyId }),
    ]);
    assert.deepEqual(concurrentRestores.map((response) => response.status).sort(), [200, 404]);

    // Unknown revision => 404.
    const badRestore = await alice('POST', `/api/tasks/${taskId}/restore`, { rev: 9999 });
    assert.equal(badRestore.status, 404);
  } finally {
    await srv.close();
  }
});

test('Authorization matrix: other readers do not see work-log-only history timing', async () => {
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
    const aliceId = (await srv.store.getUserByUsername('alice')).id;
    await srv.store.createUser({ username: 'bob', password: 'bobpass', displayName: 'Bob' });
    const bobId = (await srv.store.getUserByUsername('bob')).id;
    const bob = createCookieClient(srv.baseUrl);
    assert.equal((await bob('POST', '/api/auth/login', { username: 'bob', password: 'bobpass' })).status, 200);
    const project = (await alice('POST', '/api/projects', { name: 'Shared history' })).data;
    assert.equal((await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'editor' })).status, 201);
    const task = await alice('POST', '/api/tasks', { title: 'Shared task', projectId: project.id });
    assert.equal(task.status, 201);
    const date = '2026-12-25';
    assert.equal((await bob('PUT', `/api/tasks/${task.data.id}/work/${date}`, { hours: 0.75 })).status, 200);
    assert.equal((await bob('PATCH', `/api/tasks/${task.data.id}`, { title: 'Editor title' })).status, 200);
    assert.equal((await alice('PUT', `/api/tasks/${task.data.id}/work/${date}`, { hours: 1.5 })).status, 200);
    assert.equal((await alice('PATCH', `/api/tasks/${task.data.id}`, { title: 'Visible title change' })).status, 200);
    await srv.db.query('UPDATE task_history SET changed_at = $1 WHERE task_id = $2', [
      '2026-12-25T12:00:00.000Z', task.data.id,
    ]);

    const ownerResponse = await alice('GET', `/api/tasks/${task.data.id}/history`);
    assert.equal(ownerResponse.status, 200);
    const ownerHistory = ownerResponse.data.history;
    assert.equal(ownerHistory.some((row) => row.changes.work?.new.workHours[date] === 1.5), true);
    assert.equal(ownerHistory.some((row) => row.changes.title?.new === 'Editor title'), true);
    assert.equal(ownerHistory.find((row) => row.changes.title?.new === 'Editor title').rev, null);
    const aliceHistoryRows = await srv.db.query(
      'SELECT id, rev FROM task_history WHERE task_id = $1 AND user_id = $2 ORDER BY rev DESC',
      [task.data.id, aliceId]
    );
    assert.deepEqual(ownerHistory.filter((row) => aliceHistoryRows.rows.some((own) => own.id === row.id))
      .map((row) => row.id), aliceHistoryRows.rows.map((row) => row.id));
    const readerResponse = await bob('GET', `/api/tasks/${task.data.id}/history`);
    assert.equal(readerResponse.status, 200);
    const readerHistory = readerResponse.data.history;
    assert.equal(readerHistory.some((row) => row.changes.work?.new.workHours[date] === 1.5), false);
    assert.equal(readerHistory.some((row) => row.changes.work?.new.workHours[date] === 0.75), true);
    const aliceVisibleHistory = readerHistory.filter((row) => aliceHistoryRows.rows.some((own) => own.id === row.id));
    assert.equal(aliceVisibleHistory.some((row) => row.changes.work), false);
    assert.equal(aliceVisibleHistory.every((row) => row.rev === null), true);
    assert.equal(aliceVisibleHistory.every((row) => Object.keys(row.snapshot.workHours || {}).length === 0 &&
      row.snapshot.workDays.length === 0), true);
    assert.deepEqual(readerHistory.map((row) => row.displayRev),
      readerHistory.map((_, index) => readerHistory.length - index));

    const editorRevision = ownerHistory.find((row) => row.changes.title?.new === 'Editor title');
    assert.ok(editorRevision?.id);
    const privateWorkRevision = await srv.db.query(
      'SELECT id FROM task_history WHERE task_id = $1 AND user_id = $2 AND rev = 1',
      [task.data.id, bobId]
    );
    assert.equal((await alice('POST', `/api/tasks/${task.data.id}/restore`, {
      historyId: privateWorkRevision.rows[0].id,
    })).status, 404);
    const workBeforeRestore = await srv.db.query(
      'SELECT user_id, work_date, hours FROM work_logs WHERE task_id = $1 ORDER BY user_id',
      [task.data.id]
    );
    const restore = await alice('POST', `/api/tasks/${task.data.id}/restore`, { historyId: editorRevision.id });
    assert.equal(restore.status, 200, JSON.stringify(restore.data));
    assert.equal(restore.data.title, 'Editor title');
    const workAfterRestore = await srv.db.query(
      'SELECT user_id, work_date, hours FROM work_logs WHERE task_id = $1 ORDER BY user_id',
      [task.data.id]
    );
    assert.deepEqual(workAfterRestore.rows, workBeforeRestore.rows);

    const privateTrashSnapshot = {
      id: 'private-trash-task', creatorId: bobId, ownerId: aliceId,
      title: 'Private trash work', workDays: [date], workHours: { [date]: 2.25 },
    };
    await srv.db.query(
      `INSERT INTO task_history
       (id, user_id, task_id, rev, changed_at, actor, action, changes, snapshot, trash_restore_eligible)
       VALUES ('h_private_trash', $1, 'private-trash-task', 1, $2, 'bob', 'delete', $3::jsonb, $4::jsonb, TRUE)`,
      [bobId, new Date().toISOString(), JSON.stringify({ deleted: { old: 'Private trash work', new: null } }),
        JSON.stringify(privateTrashSnapshot)]
    );
    const ownerTrash = (await alice('GET', '/api/trash')).data.deleted
      .find((entry) => entry.taskId === 'private-trash-task');
    const actorTrash = (await bob('GET', '/api/trash')).data.deleted
      .find((entry) => entry.taskId === 'private-trash-task');
    assert.deepEqual(ownerTrash.snapshot.workDays, []);
    assert.deepEqual(ownerTrash.snapshot.workHours, {});
    assert.equal(ownerTrash.rev, null);
    assert.deepEqual(actorTrash.snapshot.workDays, [date]);
    assert.deepEqual(actorTrash.snapshot.workHours, { [date]: 2.25 });
    assert.equal(actorTrash.rev, 1);
    const restoredPrivateTrash = await alice('POST', '/api/tasks/private-trash-task/restore', {
      historyId: 'h_private_trash',
    });
    assert.equal(restoredPrivateTrash.status, 200);
    const restoredPrivateWork = await srv.db.query(
      'SELECT user_id, work_date, hours FROM work_logs WHERE task_id = $1', ['private-trash-task']
    );
    assert.deepEqual(restoredPrivateWork.rows, [], 'trash restore must not reconstruct work logs from a snapshot');
    assert.notEqual(aliceId, bobId);
  } finally {
    await srv.close();
  }
});

/** @param {object} srv @returns {Promise<object>} Shared task fixture and actor clients. */
async function createWorkLogTombstoneFixture(srv) {
  const alice = createCookieClient(srv.baseUrl);
  await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
  await srv.store.createUser({ username: 'bob', password: 'bobpass', displayName: 'Bob' });
  const bob = createCookieClient(srv.baseUrl);
  assert.equal((await bob('POST', '/api/auth/login', { username: 'bob', password: 'bobpass' })).status, 200);
  const project = (await alice('POST', '/api/projects', { name: 'Work-log tombstones' })).data;
  assert.equal((await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'editor' })).status, 201);
  const task = (await alice('POST', '/api/tasks', { title: 'Tombstone task', projectId: project.id })).data;
  const date = '2026-12-24';
  assert.equal((await alice('PUT', `/api/tasks/${task.id}/work/${date}`, { hours: 1.25 })).status, 200);
  assert.equal((await bob('PUT', `/api/tasks/${task.id}/work/${date}`, { hours: 0.75 })).status, 200);
  return { alice, bob, task, date };
}

async function readTaskWorkLogs(srv, taskId) {
  const result = await srv.db.query(
    'SELECT user_id, task_id, work_date, hours, task_title FROM work_logs WHERE task_id = $1 ORDER BY user_id',
    [taskId]
  );
  return result.rows;
}

async function assertDiaryWorkProjection(client, taskId, date, hours, historical) {
  const state = await client('GET', '/api/state');
  if (!historical) {
    const task = state.data.tasks.find((entry) => entry.id === taskId);
    assert.deepEqual(task.workDays, [date]);
    assert.equal(task.workHours[date], hours);
    return;
  }
  const entry = state.data.days[date].extras.find((item) => item.historical && item.title === 'Tombstone task');
  assert.equal(entry.historical, true);
  assert.equal(entry.hours, hours);
  assert.equal(Object.hasOwn(entry, 'taskId'), false);
  assert.equal(Object.hasOwn(entry, 'projectId'), false);
  assert.equal(entry.id.includes(taskId), false);
}

test('Trash tombstones preserve every actor work log through delete and restore', async () => {
  const srv = await startTestServer();
  try {
    const { alice, bob, task, date } = await createWorkLogTombstoneFixture(srv);
    const beforeDelete = await readTaskWorkLogs(srv, task.id);
    assert.equal(beforeDelete.length, 2);
    assert.equal((await alice('DELETE', `/api/tasks/${task.id}`)).status, 200);
    assert.deepEqual(await readTaskWorkLogs(srv, task.id), beforeDelete);
    const reusedId = await alice('POST', '/api/tasks', { id: task.id, title: 'Reuse blocked' });
    assert.equal(reusedId.status, 409);
    assert.equal(reusedId.data.code, 'TASK_ID_RESERVED');
    await assertDiaryWorkProjection(alice, task.id, date, 1.25, true);
    await assertDiaryWorkProjection(bob, task.id, date, 0.75, true);
    const deletion = (await alice('GET', '/api/trash')).data.deleted.find((entry) => entry.taskId === task.id);
    assert.ok(deletion?.historyId);
    assert.equal((await alice('POST', `/api/tasks/${task.id}/restore`, { historyId: deletion.historyId })).status, 200);
    assert.deepEqual(await readTaskWorkLogs(srv, task.id), beforeDelete);
    await assertDiaryWorkProjection(alice, task.id, date, 1.25, false);
    await assertDiaryWorkProjection(bob, task.id, date, 0.75, false);
  } finally {
    await srv.close();
  }
});

test('Trash purge deletes the lifecycle only for its deleting actor', async () => {
  const srv = await startTestServer();
  try {
    const { alice, bob, task } = await createWorkLogTombstoneFixture(srv);
    const image = await alice('POST', '/api/attachments', {
      mime: 'image/png', base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=',
      filename: 'purge.png', projectId: task.projectId, taskId: task.id,
    });
    assert.equal(image.status, 201);
    const projectImage = await alice('POST', '/api/attachments', {
      mime: 'image/png', base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=',
      filename: 'project.png', projectId: task.projectId,
    });
    assert.equal((await bob('GET', image.data.url)).status, 200);
    assert.equal((await alice('PATCH', `/api/tasks/${task.id}`, { projectId: null })).status, 200);
    assert.equal((await alice('GET', image.data.url)).status, 200);
    assert.equal((await bob('GET', image.data.url)).status, 404);
    assert.equal((await alice('PATCH', `/api/tasks/${task.id}`, { projectId: task.projectId })).status, 200);
    assert.equal((await bob('GET', image.data.url)).status, 200);
    assert.equal((await alice('DELETE', `/api/tasks/${task.id}`)).status, 200);
    assert.equal((await alice('GET', image.data.url)).status, 200);
    assert.equal((await bob('GET', image.data.url)).status, 404);
    const visibleTrash = (await alice('GET', '/api/trash')).data.deleted.find((entry) => entry.taskId === task.id);
    assert.equal(visibleTrash.purgeEligible, true);
    assert.equal((await bob('DELETE', `/api/trash/${task.id}`)).status, 404);
    assert.equal((await readTaskWorkLogs(srv, task.id)).length, 2);

    assert.deepEqual((await alice('DELETE', `/api/trash/${task.id}`)).data, { ok: true });
    assert.equal((await alice('GET', image.data.url)).status, 404);
    assert.equal((await alice('GET', projectImage.data.url)).status, 200);
    assert.deepEqual(await readTaskWorkLogs(srv, task.id), []);
    assert.deepEqual((await srv.db.query('SELECT id FROM task_history WHERE task_id = $1', [task.id])).rows, []);
    assert.equal((await alice('POST', `/api/tasks/${task.id}/restore`, { historyId: 'stale' })).status, 404);
    assert.equal((await alice('POST', '/api/tasks', { id: task.id, title: 'Reused after purge' })).status, 201);
  } finally {
    await srv.close();
  }
});

test('Authorization matrix: task history and trash hide unreadable project associations', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = createCookieClient(srv.baseUrl);
  await alice('POST', '/api/auth/setup', { username: 'alice', password: 'secret' });
  const bob = (await createLoggedInClient(srv, { username: 'bob', password: 'secret' })).client;
  const project = (await alice('POST', '/api/projects', { name: 'Private association' })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'owner' });
  const task = (await alice('POST', '/api/tasks', { title: 'Owned task' })).data;
  assert.equal((await alice('PATCH', `/api/tasks/${task.id}`, { projectId: project.id })).status, 200);
  await srv.db.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, task.ownerId]);

  const ownerHistory = await alice('GET', `/api/tasks/${task.id}/history`);
  assert.equal(ownerHistory.status, 200);
  assert.equal(ownerHistory.data.history[0].snapshot.projectId, null);
  assert.equal(ownerHistory.data.history[0].changes.projectId.new, null);
  const memberHistory = await bob('GET', `/api/tasks/${task.id}/history`);
  assert.equal(memberHistory.data.history[0].snapshot.projectId, project.id);
  assert.equal(memberHistory.data.history[0].changes.projectId.new, project.id);

  assert.equal((await alice('DELETE', `/api/tasks/${task.id}`)).status, 200);
  const trash = await alice('GET', '/api/trash');
  assert.equal(trash.data.deleted[0].snapshot.projectId, null);
});

test('Task live revision restore preserves the current project association', async () => {
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
    const originalProject = (await alice('POST', '/api/projects', { name: 'Original project' })).data;
    const currentProject = (await alice('POST', '/api/projects', { name: 'Current project' })).data;
    const task = (await alice('POST', '/api/tasks', {
      title: 'Restore project scope', projectId: originalProject.id,
    })).data;
    const history = (await alice('GET', `/api/tasks/${task.id}/history`)).data.history;
    const originalRevision = history.find((entry) => entry.snapshot.projectId === originalProject.id);
    assert.ok(originalRevision);

    assert.equal((await alice('PATCH', `/api/tasks/${task.id}`, {
      projectId: currentProject.id,
    })).status, 200);
    const restored = await alice('POST', `/api/tasks/${task.id}/restore`, {
      historyId: originalRevision.id,
    });

    assert.equal(restored.status, 200);
    assert.equal(restored.data.projectId, currentProject.id);
  } finally {
    await srv.close();
  }
});
