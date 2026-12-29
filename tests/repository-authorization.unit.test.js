'use strict';

/** Direct project and subtask repository authorization regression tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSubtaskRepo } = require('../server/repositories/subtask-repo');
const { createProjectRepo } = require('../server/repositories/project-repo');
const { createProjectAccess } = require('../server/services/project-access');
const projectCapabilities = createProjectAccess({}).projectCapabilities;

test('subtask repository rejects incomplete authorization dependencies', () => {
  assert.throws(() => createSubtaskRepo({}, {}), TypeError);
  assert.throws(() => createSubtaskRepo({}, { policy: { authorize() {} } }), TypeError);
});

test('subtask repository covers permission, missing-row, no-op, update and delete races', async () => {
  let taskExists = true;
  let permission = true;
  let snapshot = { title: 'task' };
  let updateReturnsRow = true;
  let deleteCount = 1;
  let emptySubtaskRead = false;
  let subtaskParent = 't1';
  let reparentOnLock = false;
  const calls = [], policyActions = [], mutationWrites = [];
  const db = { async transaction(fn) { return fn(this); }, async query(sql, params = []) {
    calls.push(sql);
    if (/^(INSERT|UPDATE|DELETE)\b/.test(sql.trim())) mutationWrites.push({ sql, params });
    if (sql.startsWith('SELECT task_id FROM subtasks')) return { rows: taskExists ? [{ task_id: subtaskParent }] : [] };
    if (sql.startsWith('SELECT COALESCE(MAX(position)')) return { rows: [{ max_pos: null }] };
    if (sql.startsWith('SELECT id, title, done, note')) return { rows: emptySubtaskRead ? [] : [{ id: 's1', title: 'Sub', done: 1, note: '' }] };
    if (sql.startsWith('UPDATE subtasks')) return { rows: updateReturnsRow && params.at(-1) === subtaskParent ? [{ id: 's1', title: 'Sub', done: true, note: '' }] : [] };
    if (sql.startsWith('DELETE FROM subtasks')) return { rowCount: params[1] === subtaskParent ? deleteCount : 0 };
    return { rows: [] };
  } };
  const history = {
    async buildTaskSnapshotTx() { return snapshot; },
    async recordHistoryTx() { calls.push('history'); },
  };
  const policy = {
    async authorize(_tx, request) { policyActions.push(request.action); return permission; },
  };
  const repo = createSubtaskRepo(db, { history, policy, async lockTaskAccessTx() {
    if (reparentOnLock) { subtaskParent = 't2'; reparentOnLock = false; }
  } });

  permission = false;
  calls.length = 0;
  assert.equal(await repo.addSubtask('u1', 't1'), null);
  assert.equal(await repo.updateSubtask('u1', 's1', { title: 'x' }), null);
  assert.equal(await repo.deleteSubtask('u1', 's1'), false);
  assert.equal(await repo.reorderSubtasks('u1', 't1', ['s1']), false);
  assert.equal(calls.some((sql) => /^(INSERT|UPDATE|DELETE)\b/.test(sql)), false);
  assert.equal(calls.includes('history'), false);
  permission = true;

  taskExists = false;
  snapshot = null;
  assert.equal(await repo.addSubtask('u1', 't1'), null);
  assert.equal(await repo.updateSubtask('u1', 's1', { title: 'x' }), null);
  assert.equal(await repo.deleteSubtask('u1', 's1'), false);
  taskExists = true;
  snapshot = { title: 'task' };

  const added = await repo.addSubtask('u1', 't1', { id: 'provided', title: 'New' });
  assert.deepEqual(added, { id: 'provided', title: 'New', done: false, note: '' });
  assert.match((await repo.addSubtask('u1', 't1')).id, /^s/);
  snapshot = null;
  assert.equal(await repo.addSubtask('u1', 't1'), null);
  snapshot = { title: 'task' };
  assert.deepEqual(await repo.updateSubtask('u1', 's1'), { id: 's1', title: 'Sub', done: true, note: '' });
  emptySubtaskRead = true;
  assert.equal(await repo.updateSubtask('u1', 's1'), null);
  emptySubtaskRead = false;
  updateReturnsRow = false;
  assert.equal(await repo.updateSubtask('u1', 's1', { done: false }), null);
  updateReturnsRow = true;
  assert.deepEqual(await repo.updateSubtask('u1', 's1', { title: 'Changed', done: false, note: 'note' }), { id: 's1', title: 'Sub', done: true, note: '' });
  assert.deepEqual(mutationWrites.at(-1).params, ['Changed', false, 'note', 's1', 't1']);
  assert.match(mutationWrites.at(-1).sql, /UPDATE subtasks SET title = \$1, done = \$2, note = \$3 WHERE id = \$4 AND task_id = \$5/);
  deleteCount = 0;
  calls.length = 0;
  assert.equal(await repo.deleteSubtask('u1', 's1'), false);
  assert.equal(calls.includes('history'), false, 'a zero-row delete must not write history');
  deleteCount = 1;
  assert.equal(await repo.deleteSubtask('u1', 's1'), true);
  assert.equal(calls.includes('history'), true, 'a successful delete records history');
  reparentOnLock = true;
  calls.length = 0;
  assert.equal(await repo.updateSubtask('u1', 's1', { title: 'stale parent' }), null);
  subtaskParent = 't1';
  reparentOnLock = true;
  assert.equal(await repo.deleteSubtask('u1', 's1'), false);
  assert.equal(calls.includes('history'), false, 'a reparented row cannot write history under the stale task');
  reparentOnLock = false;
  subtaskParent = 't1';
  snapshot = null;
  assert.equal(await repo.reorderSubtasks('u1', 't1', []), false);
  snapshot = { title: 'task' };
  assert.equal(await repo.reorderSubtasks('u1', 't1', ['s1']), true);
  assert.deepEqual([...new Set(policyActions)], ['subtask.create', 'subtask.update', 'subtask.delete', 'subtask.reorder']);
});

test('project repository covers assignment guards and unique-race translation', async () => {
  let projectRow = null;
  let insertFailure = null;
  let updateFailure = null;
  let duplicateName = false;
  let openCount = 0;
  let projectRole = 'owner';
  let actorActive = true;
  const mutations = [];
  const projectUpdates = [];
  const access = {
    async roleFor() { return projectRole; },
    async membersFor() { return []; }, async lockProjectTx() {}, projectCapabilities,
    async authorize(_q, { action }) { return action === 'project.read' ? projectRole !== null :
      action === 'project.manage' ? projectRole === 'owner' :
        ['project.editTasks', 'project.description.update'].includes(action) && ['owner', 'editor'].includes(projectRole); },
  };
  const db = {
    async transaction(fn) { return fn(this); },
    async query(sql, params = []) {
      if (/^(INSERT|UPDATE|DELETE)\b/.test(sql.trim())) mutations.push(sql);
      if (sql.startsWith('SELECT is_active, deleted_at FROM users WHERE id = $1')) {
        return { rows: actorActive ? [{ is_active: true, deleted_at: null }] : [] };
      }
      if (sql.includes('JOIN project_members pm ON pm.project_id = p.id') && sql.includes('FOR UPDATE')) {
        return { rows: projectRow ? [{ status: projectRow.status, role: projectRole }] : [] };
      }
      if (sql.includes('SELECT id FROM projects')) return { rows: duplicateName ? [{ id: 'p2' }] : [] };
      if (sql.startsWith('INSERT INTO projects')) {
        if (insertFailure) throw insertFailure;
        projectRow = { id: 'p1', user_id: 'u1', name: params[2], status: 'active' };
        return { rows: [] };
      }
      if (sql.startsWith('INSERT INTO project_members')) return { rows: [] };
      if (sql.includes('SELECT p.id, p.name')) return { rows: projectRow ? [{ ...projectRow, role: 'owner' }] : [] };
      if (sql.startsWith('SELECT * FROM projects')) return { rows: projectRow ? [projectRow] : [] };
      if (sql.startsWith('UPDATE projects')) {
        projectUpdates.push({ sql, params });
        if (updateFailure) throw updateFailure;
        return { rows: [] };
      }
      if (sql.includes('SELECT COUNT(*)::int AS n FROM tasks')) return { rows: [{ n: openCount }] };
      return { rows: [] };
    },
  };
  const repo = createProjectRepo(db, { access, links: { async syncSource() {} } });
  assert.equal(await repo.assertAssignable(db, 'u1', null), null);
  await assert.rejects(() => repo.assertAssignable(db, 'u1', 'missing'), { status: 404 });
  assert.equal(await repo.assignableProjectId(db, 'u1', 'missing'), null);
  assert.equal((await repo.createProject('u1', { name: 'Project' })).name, 'Project');
  actorActive = false;
  mutations.length = 0;
  await assert.rejects(() => repo.createProject('u1', { name: 'Denied project' }), { status: 401, code: 'USER_INACTIVE' });
  assert.deepEqual(mutations, [], 'an inactive actor cannot create a project');
  actorActive = true;
  projectRow = null;
  const created = await repo.createProject('u1', { name: 'Created', sortOrder: 3, icon: 'icon', description: 'description' });
  assert.equal(created.name, 'Created');
  insertFailure = { code: '23505', message: 'unique' };
  await assert.rejects(() => repo.createProject('u1', { name: 'Project' }), { status: 409 });
  insertFailure = { code: 'XX000', message: 'database unavailable' };
  await assert.rejects(() => repo.createProject('u1', { name: 'Project' }), (err) => err.message === 'database unavailable');
  projectRow = { id: 'p1', user_id: 'u1', name: 'Project', status: 'active' };
  projectRole = 'viewer';
  await assert.rejects(() => repo.assertAssignable(db, 'u1', 'p1'), { status: 403 });
  mutations.length = 0;
  await assert.rejects(() => repo.updateProject('u1', 'p1', { name: 'Denied' }), { status: 403 });
  assert.deepEqual(mutations, [], 'a denied project update must not issue a mutation');
  projectRole = 'owner';
  await assert.rejects(() => repo.updateProject('u1', 'p1', { unexpected: true }), { status: 400 });
  updateFailure = { code: '23505', message: 'unique' };
  await assert.rejects(() => repo.updateProject('u1', 'p1', { name: 'Renamed' }), { status: 409 });
  updateFailure = null;
  duplicateName = true;
  await assert.rejects(() => repo.updateProject('u1', 'p1', { name: 'Taken' }), { status: 409 });
  duplicateName = false;
  await repo.updateProject('u1', 'p1', { sortOrder: 'not-a-number', icon: '', color: '', description: '' });
  assert.ok(projectUpdates.at(-1).params.includes(0), 'invalid sort order is persisted as zero');
  projectRow.description = 'previous';
  await repo.updateProject('u1', 'p1', { description: '<p>new</p>' });
  assert.ok(projectUpdates.at(-1).params.includes('<p>new</p>'));
  await repo.updateProject('u1', 'p1', { sortOrder: 3 });
  assert.ok(projectUpdates.at(-1).params.includes(3));
  projectRow = null;
  projectRole = null;
  assert.equal(await repo.updateProject('outsider', 'missing', { name: 'noop' }), null);
  projectRole = 'owner';
  assert.equal(await repo.updateProject('u1', 'missing', { name: 'noop' }), null);
  projectRow = { id: 'p1', user_id: 'u1', name: 'Project', status: 'archived' };
  assert.equal((await repo.completeProject('u1', 'p1')).invalidState, true);
  projectRow = null;
  assert.equal(await repo.completeProject('u1', 'missing'), null);
  projectRow = { id: 'p1', user_id: 'u1', name: 'Project', status: 'active' };
  openCount = 1;
  assert.equal((await repo.completeProject('u1', 'p1')).blocked, true);
  openCount = 0;
  projectRole = 'viewer';
  mutations.length = 0;
  await assert.rejects(() => repo.completeProject('u1', 'p1'), { status: 403 });
  assert.deepEqual(mutations, [], 'a viewer cannot complete a project');
  projectRole = 'owner';
  assert.equal((await repo.completeProject('u1', 'p1')).blocked, undefined);
});

test('project membership repository covers invalid roles, conflicts and lifecycle guards', async () => {
  let role = 'owner';
  let actorActive = true;
  let memberRole = 'editor';
  let userRow = { id: 'u2', username: 'bob', display_name: null, is_active: true };
  let projectRow = { id: 'p1', user_id: 'u1', name: 'Project', status: 'active', open_count: 0, total_count: 2 };
  let ownerCount = 2;
  let taskCount = 0;
  let deleteCount = 1;
  let updateCount = 1;
  let projectUpdateError = null;
  let addFailure = null;
  let duplicateName = false;
  let revokeOwnerAfterProjectLock = false;
  const mutations = [];
  const statements = [];
  const db = {
    async transaction(fn) { return fn(this); },
    async query(sql, params = []) {
      statements.push(sql);
      if (/^(INSERT|UPDATE|DELETE)\b/.test(sql.trim())) mutations.push(sql);
      if (sql.startsWith('SELECT is_active, deleted_at FROM users WHERE id = $1')) {
        return { rows: actorActive ? [{ is_active: true, deleted_at: null }] : [] };
      }
      if (sql.startsWith('SELECT * FROM projects')) return { rows: projectRow ? [projectRow] : [] };
      if (sql.includes('SELECT p.id, p.name')) return { rows: projectRow ? [{ ...projectRow, role }] : [] };
      if (sql.startsWith('SELECT id FROM projects')) {
        if (sql.includes('FOR UPDATE') && revokeOwnerAfterProjectLock) {
          role = 'editor';
          revokeOwnerAfterProjectLock = false;
        }
        return { rows: duplicateName ? [{ id: 'p2' }] : [] };
      }
      if (sql.startsWith('SELECT role FROM project_members')) return { rows: memberRole ? [{ role: memberRole }] : [] };
      if (sql.startsWith('SELECT id, username, display_name FROM users WHERE LOWER(username)')) {
        return { rows: userRow && params[0] ? [userRow] : [] };
      }
      if (sql.startsWith('SELECT id, username, display_name, is_active')) return { rows: userRow && params[0] ? [userRow] : [] };
      if (sql.startsWith('SELECT id, username, display_name, is_active, deleted_at FROM users WHERE id = $1 FOR UPDATE')) {
        return { rows: userRow ? [userRow] : [] };
      }
      if (sql.startsWith('SELECT username, display_name FROM users')) return { rows: userRow ? [userRow] : [] };
      if (sql.startsWith('SELECT COUNT(*)::int AS n FROM project_members')) return { rows: [{ n: ownerCount }] };
      if (sql.startsWith('SELECT COUNT(*)::int AS n FROM tasks')) return { rows: [{ n: taskCount }] };
      if (sql.startsWith('INSERT INTO project_members')) {
        if (addFailure) throw addFailure;
        return { rows: [] };
      }
      if (sql.startsWith('UPDATE project_members')) return { rowCount: updateCount, rows: [] };
      if (sql.startsWith('DELETE FROM project_members')) return { rowCount: deleteCount, rows: [] };
      if (sql.startsWith('UPDATE projects')) {
        if (projectUpdateError) throw projectUpdateError;
        return { rowCount: updateCount, rows: [] };
      }
      if (sql.startsWith('DELETE FROM projects')) return { rows: [] };
      if (sql.includes('FROM users u') && sql.includes('NOT EXISTS')) return { rows: [{ id: 'u3', username: 'carol', display_name: null }] };
      return { rows: [] };
    },
  };
  const access = { async roleFor() { return role; }, async authorize(_q, { action }) { return action === 'project.read' ? !!role : action === 'project.manage' ? role === 'owner' : !!role; }, async membersFor() { return []; }, async lockProjectTx() {}, projectCapabilities };
  const repo = createProjectRepo(db, { access });

  projectRow = null;
  assert.equal(await repo.reopenProject('u1', 'p1'), null);
  assert.equal(await repo.archiveProject('u1', 'p1'), null);
  assert.equal(await repo.deleteProject('u1', 'p1'), null);
  role = null;
  assert.equal(await repo.listMembers('u1', 'p1'), null);
  projectRow = { id: 'p1', user_id: 'u1', name: 'Project', status: 'active', open_count: 0, total_count: 2 };
  role = 'owner';
  assert.deepEqual(await repo.listMembers('u1', 'p1'), []);

  role = 'viewer';
  mutations.length = 0;
  await assert.rejects(() => repo.reopenProject('u1', 'p1'), { status: 403 });
  await assert.rejects(() => repo.archiveProject('u1', 'p1'), { status: 403 });
  await assert.rejects(() => repo.deleteProject('u1', 'p1'), { status: 403 });
  await assert.rejects(() => repo.addMember('u1', 'p1'), { status: 403 });
  await assert.rejects(() => repo.updateMember('u1', 'p1', 'u2', { role: 'editor' }), { status: 403 });
  await assert.rejects(() => repo.removeMember('u1', 'p1', 'u2'), { status: 403 });
  await assert.rejects(() => repo.listShareCandidates('u1', 'p1'), { status: 403 });
  assert.deepEqual(mutations, [], 'viewer-denied project and membership operations must not mutate rows');
  role = 'owner';
  actorActive = false;
  mutations.length = 0;
  for (const action of [
    () => repo.addMember('u1', 'p1', { username: 'bob' }),
    () => repo.updateMember('u1', 'p1', 'u2', { role: 'editor' }), () => repo.removeMember('u1', 'p1', 'u2'),
    () => repo.reopenProject('u1', 'p1'), () => repo.archiveProject('u1', 'p1'), () => repo.deleteProject('u1', 'p1'),
  ]) await assert.rejects(action, { status: 401, code: 'USER_INACTIVE' });
  assert.deepEqual(mutations, [], 'inactive actors cannot mutate project membership or lifecycle');
  actorActive = true;
  assert.equal((await repo.reopenProject('u1', 'p1')).id, 'p1');
  projectRow.status = 'completed';
  duplicateName = true;
  await assert.rejects(() => repo.reopenProject('u1', 'p1'), { status: 409 });
  duplicateName = false;
  projectUpdateError = { code: '23505', message: 'unique' };
  await assert.rejects(() => repo.reopenProject('u1', 'p1'), { status: 409 });
  projectUpdateError = null;
  assert.equal((await repo.reopenProject('u1', 'p1')).id, 'p1');
  projectRow.status = 'active';
  updateCount = 0;
  assert.equal((await repo.archiveProject('u1', 'p1')).status, 'active');
  updateCount = 1;
  assert.equal((await repo.archiveProject('u1', 'p1')).id, 'p1');
  projectRow = null;
  assert.equal(await repo.deleteProject('u1', 'missing'), null);
  projectRow = { id: 'p1', user_id: 'u1', name: 'Project', status: 'active', open_count: 1, total_count: 2 };
  assert.deepEqual(await repo.deleteProject('u1', 'p1'), { openCount: 1, totalCount: 2 });

  mutations.length = 0;
  await assert.rejects(() => repo.addMember('u1', 'p1', { username: 'bob', role: 'bad' }), { status: 400 });
  assert.deepEqual(mutations, [], 'invalid member roles must not issue mutations');
  userRow = null;
  mutations.length = 0;
  await assert.rejects(() => repo.addMember('u1', 'p1', { username: 'bob' }), { status: 404 });
  assert.deepEqual(mutations, [], 'missing users must not be added');
  userRow = { id: 'u2', username: 'bob', is_active: false };
  mutations.length = 0;
  await assert.rejects(() => repo.addMember('u1', 'p1', { username: 'bob' }), { status: 404 });
  assert.deepEqual(mutations, [], 'inactive users must not be added');
  userRow = { id: 'u2', username: 'bob', display_name: '', is_active: true };
  revokeOwnerAfterProjectLock = true;
  mutations.length = 0;
  await assert.rejects(() => repo.addMember('u1', 'p1', { username: 'bob' }), { status: 403 });
  assert.deepEqual(mutations, [], 'a revoked owner cannot add a member after acquiring the project lock');
  role = 'owner';
  addFailure = { code: '23505', message: 'unique' };
  await assert.rejects(() => repo.addMember('u1', 'p1', { username: 'bob' }), { status: 409 });
  addFailure = { code: 'XX000', message: 'query failed' };
  await assert.rejects(() => repo.addMember('u1', 'p1', { username: 'bob' }), (err) => err.message === 'query failed');
  addFailure = null;
  statements.length = 0;
  assert.equal((await repo.addMember('u1', 'p1', { username: 'bob' })).displayName, 'bob');
  const projectLockIndex = statements.findIndex((sql) => /SELECT id FROM projects WHERE id = \$1 FOR UPDATE/.test(sql));
  const targetLockIndex = statements.findIndex((sql) => /SELECT id, username, display_name, is_active, deleted_at FROM users.*FOR UPDATE/.test(sql));
  assert.ok(projectLockIndex >= 0 && targetLockIndex > projectLockIndex);
  mutations.length = 0;
  await assert.rejects(() => repo.addMember('u1', 'p1', {}), { status: 404 });
  assert.deepEqual(mutations, [], 'an empty username must not issue an insert');

  mutations.length = 0;
  await assert.rejects(() => repo.updateMember('u1', 'p1', 'u2', { role: 'bad' }), { status: 400 });
  await assert.rejects(() => repo.updateMember('u1', 'p1', 'u2', {}), { status: 400 });
  assert.deepEqual(mutations, [], 'invalid role updates must not mutate membership');
  memberRole = null;
  assert.equal(await repo.updateMember('u1', 'p1', 'u2', { role: 'viewer' }), null);
  userRow = { id: 'u2', username: 'bob', is_active: false };
  assert.equal(await repo.updateMember('u1', 'p1', 'u2', { role: 'owner' }), null,
    'inactive state is not disclosed for a user who is not a project member');
  userRow = { id: 'u2', username: 'bob', is_active: true };
  assert.deepEqual(mutations, [], 'missing memberships must not be updated');
  memberRole = 'owner';
  ownerCount = 0;
  await assert.rejects(() => repo.updateMember('u1', 'p1', 'u2', { role: 'viewer' }), { status: 409 });
  assert.deepEqual(mutations, [], 'the final owner must not be demoted');
  ownerCount = 1;
  userRow = null;
  statements.length = 0;
  assert.equal((await repo.updateMember('u1', 'p1', 'u2', { role: 'editor' })).displayName, '');
  assert.ok(statements.findIndex((sql) => sql.includes('pg_advisory_xact_lock')) >= 0);
  assert.ok(statements.findIndex((sql) => /SELECT id FROM projects WHERE id = \$1 FOR UPDATE/.test(sql)) > 0);
  assert.ok(statements.findIndex((sql) => sql.includes('COUNT(*)::int AS n FROM project_members')) > 0);

  memberRole = null;
  mutations.length = 0;
  assert.equal(await repo.removeMember('u1', 'p1', 'u2'), false);
  assert.deepEqual(mutations, [], 'missing memberships must not be deleted');
  memberRole = 'owner';
  ownerCount = 0;
  await assert.rejects(() => repo.removeMember('u1', 'p1', 'u2'), { status: 409 });
  assert.deepEqual(mutations, [], 'the final owner must not be removed');
  ownerCount = 1;
  memberRole = 'editor';
  taskCount = 1;
  await assert.rejects(() => repo.removeMember('u1', 'p1', 'u2'), { status: 409 });
  assert.deepEqual(mutations, [], 'a member who owns project tasks must not be removed');
  taskCount = 0;
  deleteCount = 0;
  statements.length = 0;
  assert.equal(await repo.removeMember('u1', 'p1', 'u2'), false);
  assert.ok(statements.findIndex((sql) => sql.includes('pg_advisory_xact_lock')) >= 0);
  assert.ok(statements.findIndex((sql) => /SELECT id FROM projects WHERE id = \$1 FOR UPDATE/.test(sql)) > 0);
  assert.ok(statements.findIndex((sql) => sql.includes('COUNT(*)::int AS n FROM tasks')) > 0);
  deleteCount = 1;
  assert.equal(await repo.removeMember('u1', 'p1', 'u2'), true);

  role = null;
  await assert.rejects(() => repo.listShareCandidates('u1', 'p1'), { status: 404 });
  role = 'owner';
  assert.deepEqual(await repo.listShareCandidates('u1', 'p1'), [{ id: 'u3', username: 'carol', displayName: 'carol' }]);
});
