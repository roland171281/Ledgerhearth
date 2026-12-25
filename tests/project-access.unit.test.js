'use strict';

/** Direct decision-path tests for project/task access and comment repositories. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectAccess } = require('../server/services/project-access');
const { createCommentRepo } = require('../server/repositories/comment-repo');

function makeAccess(rowsBySql = {}) {
  const q = { async query(sql, params) {
    const result = rowsBySql[sql] || [];
    return { rows: typeof result === 'function' ? result(params) : result };
  } };
  return { access: createProjectAccess(q), q };
}

const ROLE_SQL = 'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2';
const TASK_SQL = 'SELECT id, user_id, owner_id, project_id FROM tasks WHERE id = $1';

test('project access handles missing IDs and project membership roles', async () => {
  const { access, q } = makeAccess({ [ROLE_SQL]: [{ role: 'editor' }] });
  assert.equal(await access.roleFor(q, null, 'p1'), null);
  assert.equal(await access.roleFor(q, 'u1', null), null);
  assert.equal(await access.roleFor(q, 'u1', 'p1'), 'editor');
  assert.equal(await access.canReadProject(q, 'u1', 'p1'), true);
  assert.equal(await access.canEditProjectTasks(q, 'u1', 'p1'), true);
  assert.equal(await access.canManageProject(q, 'u1', 'p1'), false);

  const { access: empty, q: emptyQ } = makeAccess();
  assert.equal(await empty.canReadProject(emptyQ, 'u1', 'missing'), false);
  assert.equal(await empty.canEditProjectTasks(emptyQ, 'u1', 'missing'), false);
  assert.equal(await empty.canManageProject(emptyQ, 'u1', 'missing'), false);
  assert.deepEqual(await empty.projectIdsFor(emptyQ, 'u1'), []);
});

test('project access resolves task owner, project member and detached task rules', async () => {
  const rows = {
    [TASK_SQL]: ([taskId]) => taskId === 't1' ? [{ id: 't1', user_id: 'creator', owner_id: null, project_id: 'p1' }] : [],
    [ROLE_SQL]: [{ role: 'viewer' }],
  };
  const { access, q } = makeAccess(rows);
  assert.equal((await access.taskRow(q, 't1')).id, 't1');
  assert.equal(await access.taskRole(q, 'creator', { user_id: 'creator', owner_id: null, project_id: 'p1' }), 'owner');
  assert.equal(await access.taskRole(q, 'viewer', { user_id: 'creator', owner_id: 'u2', project_id: 'p1' }), 'viewer');
  assert.equal(await access.taskRole(q, 'other', { user_id: 'creator', owner_id: null, project_id: null }), null);
  assert.equal(await access.canReadTask(q, 'viewer', 't1'), true);
  assert.equal(await access.canEditTask(q, 'viewer', 't1'), false);
  assert.equal(await access.canEditTask(q, 'creator', 't1'), true);
  assert.equal(await access.canDeleteTask(q, 'creator', 't1'), true);
  assert.equal(await access.canTransferTask(q, 'viewer', 't1'), false);
  assert.equal(await access.taskRow(q, 'missing'), null);
  assert.equal(await access.canReadTask(q, 'u1', 'missing'), false);
  assert.equal(await access.canEditTask(q, 'u1', 'missing'), false);
  assert.equal(await access.canDeleteTask(q, 'u1', 'missing'), false);
  assert.equal(await access.canTransferTask(q, 'u1', 'missing'), false);
});

test('project access locks a task project before authorization checks', async () => {
  const calls = [];
  const projectLocks = [];
  let projectId = 'p1';
  const q = { async query(sql, params = []) {
    calls.push(sql);
    if (sql === TASK_SQL) return { rows: [{ id: 't1', project_id: projectId }] };
    if (sql.includes('FOR UPDATE')) projectLocks.push(params[0]);
    return { rows: [] };
  } };
  const access = createProjectAccess(q);

  assert.equal((await access.lockTaskProjectTx(q, 't1', 'p2')).project_id, 'p1');
  assert.deepEqual(projectLocks, ['p1', 'p2']);
  calls.length = 0;
  projectLocks.length = 0;
  projectId = 'p2';
  assert.equal((await access.lockTaskProjectTx(q, 't2', 'p1')).project_id, 'p2');
  assert.deepEqual(projectLocks, ['p1', 'p2'], 'opposite moves acquire project locks in the same order');
  calls.length = 0;
  projectLocks.length = 0;
  projectId = null;
  assert.equal((await access.lockTaskProjectTx(q, 't1')).project_id, null);
  assert.deepEqual(calls, [TASK_SQL]);
});

test('project access lists memberships and normalizes display names', async () => {
  const sql = `SELECT pm.user_id, pm.role, pm.created_at, u.username, u.display_name
       FROM project_members pm JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = $1
       ORDER BY CASE pm.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, u.username`;
  const { access, q } = makeAccess({ [sql]: [
    { user_id: 'u1', role: 'owner', username: 'alice', display_name: 'Alice', created_at: 'now' },
    { user_id: 'u2', role: 'viewer', username: 'bob', display_name: null, created_at: 'then' },
  ] });
  assert.deepEqual(await access.projectIdsFor({ async query() { return { rows: [{ project_id: 'p1' }] }; } }, 'u1'), ['p1']);
  assert.deepEqual(await access.membersFor(q, 'p1'), [
    { id: 'u1', role: 'owner', username: 'alice', displayName: 'Alice', createdAt: 'now' },
    { id: 'u2', role: 'viewer', username: 'bob', displayName: 'bob', createdAt: 'then' },
  ]);
});

test('comment repository covers legacy owner fallback and comment result branches', async () => {
  let taskExists = false;
  let deleteCount = 0;
  const db = { async query(sql, params) {
    if (sql.startsWith('SELECT id FROM tasks')) return { rows: taskExists ? [{ id: 't1' }] : [] };
    if (sql.startsWith('UPDATE comments')) return { rows: params[1] === 'c1' ? [{ id: 'c1', task_id: 't1', text: 'Updated', created_at: 'now' }] : [] };
    if (sql.startsWith('DELETE FROM comments')) return { rowCount: deleteCount };
    return { rows: [] };
  } };
  const repo = createCommentRepo(db);
  assert.equal(await repo.addComment('u1', 't1', { text: 'no access' }), null);
  taskExists = true;
  assert.equal((await repo.addComment('u1', 't1', { text: 'hello', id: 'c1', createdAt: 'now' })).id, 'c1');
  assert.equal(await repo.updateComment('u1', 'missing', { text: 'Updated' }), null);
  assert.equal((await repo.updateComment('u1', 'c1', { text: 'Updated' })).taskId, 't1');
  assert.equal(await repo.deleteComment('u1', 'c1'), false);
  deleteCount = 1;
  assert.equal(await repo.deleteComment('u1', 'c1'), true);
  await assert.rejects(() => repo.addComment('u1', 't1', { text: '' }), /Leerer Kommentar/);
  await assert.rejects(() => repo.updateComment('u1', 'c1', { text: '' }), /Leerer Kommentar/);
  const authorized = createCommentRepo(db, { access: { async canEditTask() { return true; } } });
  assert.ok((await authorized.addComment('u1', 't1', { text: 'injected' })).id);
  const denied = createCommentRepo(db, { access: { async canEditTask() { return false; } } });
  assert.equal(await denied.addComment('u1', 't1', { text: 'denied' }), null);
});
