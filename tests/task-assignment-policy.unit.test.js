'use strict';

/** Direct policy dispatch checks for task move and ownership actions. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTaskRepo } = require('../server/repositories/task-repo');

test('task repository delegates create and trash-restore project assignment guards', async () => {
  const calls = [];
  let snapshots = 0;
  const db = { async transaction(fn) { return fn(this); }, async query(sql) {
    if (sql.includes('SELECT h.rev, h.snapshot')) return { rows: [{
      rev: 1, snapshot: JSON.stringify({ title: 'Restored', list: 'inbox', projectId: 'p-restore', tags: [], subtasks: [] }),
      action: 'delete', user_id: 'u1', changes: '{}',
    }] };
    return { rows: [] };
  } };
  const projects = {
    async assertAssignable(_tx, _userId, id) { calls.push(['create', id]); return id; },
    async assignableProjectId(_tx, _userId, id) { calls.push(['restore', id]); return id; },
    async listProjects() { return []; },
  };
  const repo = createTaskRepo(db, {
    history: {
      async buildTaskSnapshotTx() { snapshots += 1; return snapshots === 2 ? null : { title: 'Task' }; },
      async recordHistoryTx() {},
    },
    tags: { async replaceTaskLabels() {} }, projects,
    access: {
      taskVisibilityPredicate: () => 'TRUE', projectMembershipPredicate: () => 'TRUE',
      async lockTaskProjectTx() {}, async lockTaskAccessTx() {}, async authorize() { return true; },
    },
  });

  await repo.createTask('u1', { projectId: 'p-create' });
  await repo.restoreTaskRevision('u1', 't-restore', { historyId: 'h1' });
  assert.deepEqual(calls, [['create', 'p-create'], ['restore', 'p-restore']]);
});

test('task assignment sends move, detach, transfer and owner-clear actions to policy', async () => {
  const actions = [];
  const writes = [];
  let assignableCalls = 0;
  let allowed = true;
  const task = { id: 't1', user_id: 'owner', owner_id: null, project_id: 'p1' };
  const db = { async transaction(fn) { return fn(this); }, async query(sql) {
    writes.push(sql);
    return sql.includes('FROM projects p') ? { rows: [{ eligible: true }] } : { rows: [] };
  } };
  const access = {
    taskVisibilityPredicate: () => 'TRUE', projectMembershipPredicate: () => 'TRUE',
    async lockTaskProjectTx() {}, async lockTaskAccessTx() {}, async taskRow() { return task; },
    async authorize(_tx, request) { actions.push(request.action); return request.action === 'task.edit' || allowed; },
    async canEditTask() { return true; }, async canDeleteTask() { return true; }, async canTransferTask() { return true; },
  };
  const repo = createTaskRepo(db, {
    history: { async buildTaskSnapshotTx() { return { title: 'Task' }; }, async recordHistoryTx() {} },
    tags: { async replaceTaskLabels() {} },
    projects: { async assertAssignable(_tx, _userId, id) { assignableCalls++; return id || null; }, async assignableProjectId(_tx, _userId, id) { return id || null; }, async listProjects() { return []; } },
    access,
  });

  await repo.updateTask('owner', 't1', { projectId: 'p2' });
  await repo.updateTask('owner', 't1', { projectId: null });
  await repo.updateTask('owner', 't1', { ownerId: 'next-owner' });
  await repo.updateTask('owner', 't1', { ownerId: null });
  assert.deepEqual(actions, [
    'task.edit', 'task.move', 'task.edit', 'task.detach',
    'task.edit', 'task.transfer', 'task.edit', 'task.owner.clear',
  ]);
  assert.equal(writes.some((sql) => sql.startsWith('UPDATE tasks')), true);
  const actionCount = actions.length;
  await repo.updateTask('owner', 't1', { projectId: 'p1', title: 'Same project' });
  assert.equal(actions.length, actionCount + 1);
  assert.equal(actions.at(-1), 'task.edit');
  assert.equal(assignableCalls, 2);
  assert.equal(await repo.deleteTask('owner', 't1'), false);
  assert.equal(actions.at(-1), 'task.delete');
  allowed = false;
  assert.equal(await repo.updateTask('owner', 't1', { projectId: 'p2' }), null);
  await assert.rejects(() => repo.updateTask('owner', 't1', { projectId: null }), { status: 403 });
  await assert.rejects(() => repo.updateTask('owner', 't1', { ownerId: null }), { status: 403 });
});

test('task move acknowledges success when the post-commit task projection is no longer readable', async () => {
  const task = { id: 't1', user_id: 'owner', owner_id: null, project_id: 'p1' };
  const db = { async transaction(fn) { return fn(this); }, async query(sql) {
    return sql.includes('FROM projects p') ? { rows: [{ eligible: true }] } : { rows: [] };
  } };
  const access = {
    taskVisibilityPredicate: () => 'TRUE', projectMembershipPredicate: () => 'TRUE',
    async lockTaskProjectTx() {}, async lockTaskAccessTx() {}, async taskRow() { return task; },
    async authorize() { return true; }, async canEditTask() { return true; },
  };
  const repo = createTaskRepo(db, {
    history: { async buildTaskSnapshotTx() { return { title: 'Task' }; }, async recordHistoryTx() {} },
    tags: { async replaceTaskLabels() {} },
    projects: { async assertAssignable(_tx, _userId, id) { return id; }, async assignableProjectId(_tx, _userId, id) { return id; }, async listProjects() { return []; } },
    access,
  });

  assert.deepEqual(await repo.updateTask('owner', 't1', { projectId: 'p2' }), { id: 't1', ok: true });
});
