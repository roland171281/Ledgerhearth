'use strict';

/** Restore ownership tests for transferred shared tasks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Authorization matrix: current task owner can restore an older shared revision', async () => {
  const f = await transferredTaskFixture();
  try {
    assert.equal((await f.alice('PATCH', `/api/tasks/${f.taskId}`, { title: 'Later shared change' })).status, 200);
    const restored = await f.bob('POST', `/api/tasks/${f.taskId}/restore`, { historyId: f.historyId });
    assert.equal(restored.status, 200, JSON.stringify(restored.data));
    assert.equal(restored.data.title, 'Original shared title');
  } finally { await f.srv.close(); }
});

test('Authorization matrix: viewer task owner can restore a shared revision', async () => {
  const f = await transferredTaskFixture('viewer');
  try {
    assert.equal((await f.alice('PATCH', `/api/tasks/${f.taskId}`, { title: 'Later shared change' })).status, 200);
    const restored = await f.bob('POST', `/api/tasks/${f.taskId}/restore`, { historyId: f.historyId });
    assert.equal(restored.status, 200, JSON.stringify(restored.data));
    assert.equal(restored.data.title, 'Original shared title');
  } finally { await f.srv.close(); }
});

test('Authorization matrix: task owner without project membership can restore a shared revision', async () => {
  const f = await transferredTaskFixture();
  try {
    assert.equal((await f.alice('PATCH', `/api/tasks/${f.taskId}`, { title: 'Later shared change' })).status, 200);
    const bobId = (await f.srv.store.getUserByUsername('bob')).id;
    await f.srv.db.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [f.projectId, bobId]);
    const current = await f.bob('GET', `/api/tasks/${f.taskId}`);
    assert.equal(current.status, 200);
    assert.equal(current.data.projectId, null);
    const history = await f.bob('GET', `/api/tasks/${f.taskId}/history`);
    assert.equal(history.status, 200);
    assert.equal(history.data.history[0].snapshot.projectId, null);
    const restored = await f.bob('POST', `/api/tasks/${f.taskId}/restore`, { historyId: f.historyId });
    assert.equal(restored.status, 200, JSON.stringify(restored.data));
    assert.equal(restored.data.title, 'Original shared title');
    assert.equal(restored.data.projectId, null);
    const persisted = await f.srv.db.query('SELECT project_id FROM tasks WHERE id = $1', [f.taskId]);
    assert.equal(persisted.rows[0].project_id, f.projectId);
  } finally { await f.srv.close(); }
});

test('Authorization matrix: former task owner cannot restore after ownership transfer', async () => {
  const f = await transferredTaskFixture();
  try {
    assert.equal((await f.alice('PATCH', `/api/tasks/${f.taskId}`, { title: 'Current shared title' })).status, 200);
    const before = await taskState(f.srv.db, f.taskId);
    assert.equal(before.labels.length, 1);
    assert.equal(before.subtasks.length, 1);
    assert.equal(before.workLogs.length, 1);
    const formerOwnerId = (await f.srv.store.getUserByUsername('alice')).id;
    assert.equal(await f.srv.store.restoreTaskRevision(formerOwnerId, f.taskId, { historyId: f.historyId }), null);
    assert.deepEqual(await taskState(f.srv.db, f.taskId), before);
    const denied = await f.alice('POST', `/api/tasks/${f.taskId}/restore`, { historyId: f.historyId });
    assert.equal(denied.status, 404);
    assert.equal(denied.data.code, 'NOT_FOUND');
    assert.deepEqual(await taskState(f.srv.db, f.taskId), before);
  } finally { await f.srv.close(); }
});

async function transferredTaskFixture(memberRole = 'editor') {
  const srv = await startTestServer();
  const alice = createCookieClient(srv.baseUrl);
  await alice('POST', '/api/auth/setup', { username: 'alice', password: 'secret' });
  const bobRecord = await srv.store.createUser({ username: 'bob', password: 'secret' });
  const project = (await alice('POST', '/api/projects', { name: 'Restore owners' })).data;
  assert.equal((await alice('POST', `/api/projects/${project.id}/members`, {
    username: 'bob', role: memberRole,
  })).status, 201);
  const task = (await alice('POST', '/api/tasks', {
    title: 'Original shared title', projectId: project.id,
  })).data;
  const history = await srv.db.query(
    "SELECT id FROM task_history WHERE task_id = $1 AND action = 'create'",
    [task.id]
  );
  assert.equal(history.rows.length, 1);
  assert.equal((await alice('PATCH', `/api/tasks/${task.id}`, { ownerId: bobRecord.id })).status, 200);
  assert.equal((await alice('PATCH', `/api/tasks/${task.id}`, { tags: ['restore-check'] })).status, 200);
  assert.equal((await alice('POST', `/api/tasks/${task.id}/subtasks`, { title: 'Keep subtask' })).status, 201);
  assert.equal((await alice('PUT', `/api/tasks/${task.id}/work/2026-12-27`, { hours: 1.25 })).status, 200);
  const bob = createCookieClient(srv.baseUrl);
  assert.equal((await bob('POST', '/api/auth/login', { username: 'bob', password: 'secret' })).status, 200);
  return { srv, alice, bob, taskId: task.id, projectId: project.id, historyId: history.rows[0].id };
}

async function taskState(db, taskId) {
  const task = await db.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
  const labels = await db.query('SELECT * FROM task_labels WHERE task_id = $1 ORDER BY name', [taskId]);
  const subtasks = await db.query('SELECT * FROM subtasks WHERE task_id = $1 ORDER BY id', [taskId]);
  const workLogs = await db.query(
    'SELECT * FROM work_logs WHERE task_id = $1 ORDER BY user_id, work_date', [taskId]
  );
  const history = await db.query(
    'SELECT * FROM task_history WHERE task_id = $1 ORDER BY history_seq', [taskId]
  );
  return { task: task.rows, labels: labels.rows, subtasks: subtasks.rows,
    workLogs: workLogs.rows, history: history.rows };
}
