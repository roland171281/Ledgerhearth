'use strict';

/** Direct policy, visibility-query and repository authorization tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectAccess } = require('../server/services/project-access');
const { createCommentRepo } = require('../server/repositories/comment-repo');
const { createSearchRepo } = require('../server/repositories/search-repo');

function makeAccess(rowsBySql = {}) {
  const q = { async query(sql, params) {
    const result = rowsBySql[sql] ?? (sql === ACTIVE_USER_SQL ? ([userId]) => [{ id: userId }] : []);
    return { rows: typeof result === 'function' ? result(params) : result };
  } };
  return { access: createProjectAccess(q), q };
}

const ROLE_SQL = 'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2';
const TASK_SQL = 'SELECT id, user_id, owner_id, project_id FROM tasks WHERE id = $1';
const ACTIVE_USER_SQL = 'SELECT id FROM users WHERE id = $1 AND is_active = TRUE AND deleted_at IS NULL FOR SHARE';

test('project capabilities match the owner, editor, viewer and outsider policy', async () => {
  const expected = {
    owner: {
      read: true, readComments: true, readPages: true, editTasks: true, manage: true, updateDescription: true, writePages: true,
    },
    editor: {
      read: true, readComments: true, readPages: true, editTasks: true, manage: false, updateDescription: true, writePages: true,
    },
    viewer: {
      read: true, readComments: true, readPages: true, editTasks: false, manage: false, updateDescription: false, writePages: false,
    },
    outsider: {
      read: false, readComments: false, readPages: false, editTasks: false, manage: false, updateDescription: false, writePages: false,
    },
  };
  const actions = {
    read: 'project.read',
    readComments: 'project.comment.read',
    readPages: 'project.pages.read',
    editTasks: 'project.editTasks',
    manage: 'project.manage',
    updateDescription: 'project.description.update',
    writePages: 'project.pages.write',
  };
  for (const [name, role] of [['owner', 'owner'], ['editor', 'editor'], ['viewer', 'viewer'], ['outsider', null]]) {
    const { access, q } = makeAccess({ [ROLE_SQL]: role ? [{ role }] : [] });
    const capabilities = access.projectCapabilities(role);
    assert.deepEqual(capabilities, expected[name]);
    for (const [capability, action] of Object.entries(actions)) {
      assert.equal(capabilities[capability], await access.authorize(q, {
        userId: 'u1', action, resource: { type: 'project', id: 'p1' },
      }));
    }
  }
});

test('project access handles missing IDs and project membership roles', async () => {
  const { access, q } = makeAccess({ [ROLE_SQL]: [{ role: 'editor' }] });
  assert.equal(await access.roleFor(q, null, 'p1'), null);
  assert.equal(await access.roleFor(q, 'u1', null), null);
  assert.equal(await access.roleFor(q, 'u1', 'p1'), 'editor');
  assert.equal(await access.canReadProject(q, 'u1', 'p1'), true);
  assert.equal(await access.canEditProjectTasks(q, 'u1', 'p1'), true);
  assert.equal(await access.canManageProject(q, 'u1', 'p1'), false);
  assert.equal(await access.authorize(q, {
    userId: 'u1', action: 'project.editTasks', resource: { type: 'project', id: 'p1' },
  }), true);

  const { access: empty, q: emptyQ } = makeAccess();
  assert.equal(await empty.canReadProject(emptyQ, 'u1', 'missing'), false);
  assert.equal(await empty.canEditProjectTasks(emptyQ, 'u1', 'missing'), false);
  assert.equal(await empty.canManageProject(emptyQ, 'u1', 'missing'), false);
  assert.deepEqual(await empty.projectIdsFor(emptyQ, 'u1'), []);
  const { access: inactive, q: inactiveQ } = makeAccess({ [ACTIVE_USER_SQL]: [] });
  assert.equal(await inactive.authorize(inactiveQ, {
    userId: 'u1', action: 'project.read', resource: { type: 'project', id: 'p1' },
  }), false);
  assert.equal(await inactive.authorize(inactiveQ, {
    userId: 'u1', action: 'task.edit', resource: { type: 'task', id: 't1' },
  }), false);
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
  assert.equal(await access.authorize(q, {
    userId: 'viewer', action: 'task.read', resource: { type: 'task', id: 't1' },
  }), true);
  assert.equal(await access.authorize(q, {
    userId: 'viewer', action: 'task.edit', resource: { type: 'task', id: 't1' },
  }), false);
  assert.equal(await access.authorize(q, {
    userId: 'creator', action: 'task.delete', resource: { type: 'task', id: 't1' },
  }), true);
  await assert.rejects(() => access.authorize(q, {
    userId: 'u1', action: 'task.manage', resource: { type: 'task', id: 't1' },
  }), /Unsupported task authorization action/);
  assert.equal(await access.taskRow(q, 'missing'), null);
  assert.equal(await access.canReadTask(q, 'u1', 'missing'), false);
  assert.equal(await access.canEditTask(q, 'u1', 'missing'), false);
  assert.equal(await access.canDeleteTask(q, 'u1', 'missing'), false);
  assert.equal(await access.canTransferTask(q, 'u1', 'missing'), false);
});

test('visibility SQL predicates are shared and accept only safe internal identifiers', () => {
  const { access } = makeAccess();
  assert.match(access.taskVisibilityPredicate('task_row'), /COALESCE\(task_row\.owner_id, task_row\.user_id\) = \$1/);
  assert.match(access.taskVisibilityPredicate('task_row'), /pm\.project_id = task_row\.project_id AND pm\.user_id = \$1/);
  assert.match(access.projectMembershipPredicate('project_row'), /pm\.project_id = project_row\.id AND pm\.user_id = \$1/);
  assert.match(access.projectMembershipPredicate('document', 'project_id'), /pm\.project_id = document\.project_id/);
  assert.throws(() => access.taskVisibilityPredicate('t; DROP TABLE tasks'), TypeError);
  assert.throws(() => access.projectMembershipPredicate('p', 'id; DROP TABLE projects'), TypeError);
});

test('search repository requires task visibility policy', () => {
  assert.throws(() => createSearchRepo({}), TypeError);
});

test('shared authorization policy covers project and task action decisions', async () => {
  let projectRole = 'owner';
  let task = { id: 't1', user_id: 'owner', owner_id: 'owner', project_id: 'p1' };
  const q = { async query(sql, params) {
    if (sql === ACTIVE_USER_SQL) return { rows: [{ id: params[0] }] };
    if (sql === ROLE_SQL) return { rows: projectRole && params[1] !== 'outsider' ? [{ role: projectRole }] : [] };
    if (sql === TASK_SQL) return { rows: task ? [task] : [] };
    return { rows: [] };
  } };
  const access = createProjectAccess(q);
  const decide = (userId, action, resource) => access.authorize(q, { userId, action, resource });
  const project = { type: 'project', id: 'p1' };
  const taskResource = { type: 'task', id: 't1' };

  assert.equal(await decide('owner', 'project.read', project), true);
  assert.equal(await decide('owner', 'project.pages.read', project), true);
  assert.equal(await decide('owner', 'project.comment.read', project), true);
  assert.equal(await decide('owner', 'project.editTasks', project), true);
  assert.equal(await decide('owner', 'project.manage', project), true);
  assert.equal(await decide('owner', 'project.description.update', project), true);
  assert.equal(await decide('owner', 'project.pages.write', project), true);
  assert.equal(await decide('owner', 'project.attachment.upload', project), true);
  assert.equal(await decide('owner', 'project.comment.create', project), true);
  assert.equal(await decide('owner', 'project.comment.update', project), true);
  assert.equal(await decide('owner', 'project.comment.delete', project), true);
  projectRole = 'editor';
  assert.equal(await decide('editor', 'project.description.update', project), true);
  assert.equal(await decide('editor', 'project.pages.read', project), true);
  assert.equal(await decide('editor', 'project.pages.write', project), true);
  assert.equal(await decide('editor', 'project.manage', project), false);
  assert.equal(await decide('editor', 'project.comment.create', project), true);
  assert.equal(await decide('editor', 'project.comment.read', project), true);
  assert.equal(await decide('editor', 'project.comment.update', project), true);
  assert.equal(await decide('editor', 'project.comment.delete', project), true);
  projectRole = 'viewer';
  assert.equal(await decide('viewer', 'project.description.update', project), false);
  assert.equal(await decide('viewer', 'project.pages.read', project), true);
  assert.equal(await decide('viewer', 'project.pages.write', project), false);
  assert.equal(await decide('viewer', 'project.editTasks', project), false);
  assert.equal(await decide('viewer', 'project.manage', project), false);
  assert.equal(await decide('viewer', 'project.attachment.upload', project), false);
  assert.equal(await decide('viewer', 'project.comment.create', project), true);
  assert.equal(await decide('viewer', 'project.comment.read', project), true);
  assert.equal(await decide('viewer', 'project.comment.update', project), false);
  assert.equal(await decide('viewer', 'project.comment.delete', project), false);
  projectRole = null;
  assert.equal(await decide('outsider', 'project.read', project), false);
  assert.equal(await decide('outsider', 'project.pages.read', project), false);
  assert.equal(await decide('outsider', 'project.comment.read', project), false);
  assert.equal(await decide('outsider', 'project.comment.create', project), false);
  assert.equal(await decide('', 'project.read', project), false);
  assert.equal(await decide('owner', 'project.read', { type: 'project', id: '' }), false);

  task = { ...task, owner_id: 'owner' };
  assert.equal(await decide('owner', 'task.read', taskResource), true);
  assert.equal(await decide('owner', 'task.history.read', taskResource), true);
  assert.equal(await decide('owner', 'task.history.restore', taskResource), true);
  assert.equal(await decide('owner', 'task.comment.read', taskResource), true);
  assert.equal(await decide('owner', 'task.edit', taskResource), true);
  assert.equal(await decide('owner', 'task.move', taskResource), true);
  assert.equal(await decide('owner', 'task.detach', taskResource), true);
  assert.equal(await decide('owner', 'task.comment.create', taskResource), true);
  assert.equal(await decide('owner', 'task.comment.update', taskResource), true);
  assert.equal(await decide('owner', 'task.comment.delete', taskResource), true);
  for (const action of ['subtask.create', 'subtask.update', 'subtask.delete', 'subtask.reorder']) {
    assert.equal(await decide('owner', action, taskResource), true);
  }
  assert.equal(await decide('owner', 'task.transfer', taskResource), true);
  assert.equal(await decide('owner', 'task.delete', taskResource), true);
  assert.equal(await decide('owner', 'task.attachment.upload', taskResource), true);
  projectRole = 'editor';
  assert.equal(await decide('editor', 'task.history.read', taskResource), true);
  assert.equal(await decide('editor', 'task.history.restore', taskResource), false);
  assert.equal(await decide('editor', 'task.move', taskResource), true);
  assert.equal(await decide('editor', 'task.detach', taskResource), false);
  assert.equal(await decide('editor', 'task.owner.clear', taskResource), true);
  assert.equal(await decide('editor', 'task.attachment.upload', taskResource), true);
  assert.equal(await decide('editor', 'task.comment.create', taskResource), true);
  assert.equal(await decide('editor', 'task.comment.update', taskResource), true);
  assert.equal(await decide('editor', 'task.comment.delete', taskResource), true);
  for (const action of ['subtask.create', 'subtask.update', 'subtask.delete', 'subtask.reorder']) {
    assert.equal(await decide('editor', action, taskResource), true);
  }
  projectRole = 'viewer';
  assert.equal(await decide('viewer', 'task.read', taskResource), true);
  assert.equal(await decide('viewer', 'task.history.read', taskResource), true);
  assert.equal(await decide('viewer', 'task.history.restore', taskResource), false);
  assert.equal(await decide('viewer', 'task.comment.read', taskResource), true);
  assert.equal(await decide('viewer', 'task.comment.create', taskResource), false);
  assert.equal(await decide('viewer', 'task.move', taskResource), false);
  assert.equal(await decide('viewer', 'task.detach', taskResource), false);
  assert.equal(await decide('viewer', 'task.owner.clear', taskResource), false);
  assert.equal(await decide('viewer', 'task.comment.update', taskResource), false);
  assert.equal(await decide('viewer', 'task.comment.delete', taskResource), false);
  for (const action of ['subtask.create', 'subtask.update', 'subtask.delete', 'subtask.reorder']) {
    assert.equal(await decide('viewer', action, taskResource), false);
  }
  assert.equal(await decide('viewer', 'worklog.create', taskResource), true);
  assert.equal(await decide('viewer', 'worklog.update', taskResource), true);
  assert.equal(await decide('viewer', 'worklog.delete', taskResource), true);
  assert.equal(await decide('outsider', 'worklog.create', taskResource), false);
  assert.equal(await decide('outsider', 'task.history.read', taskResource), false);
  assert.equal(await decide('outsider', 'task.history.restore', taskResource), false);
  assert.equal(await decide('outsider', 'task.comment.create', taskResource), false);
  assert.equal(await decide('outsider', 'task.move', taskResource), false);
  assert.equal(await decide('outsider', 'task.detach', taskResource), false);
  assert.equal(await decide('outsider', 'task.owner.clear', taskResource), false);
  assert.equal(await decide('outsider', 'task.comment.read', taskResource), false);
  assert.equal(await decide('outsider', 'task.comment.update', taskResource), false);
  assert.equal(await decide('outsider', 'task.comment.delete', taskResource), false);
  for (const action of ['subtask.create', 'subtask.update', 'subtask.delete', 'subtask.reorder']) {
    assert.equal(await decide('outsider', action, taskResource), false);
  }
  assert.equal(await decide('viewer', 'task.attachment.upload', taskResource), false);
  assert.equal(await decide('viewer', 'task.edit', taskResource), false);
  assert.equal(await decide('viewer', 'task.delete', taskResource), false);
  task = null;
  assert.equal(await decide('owner', 'task.read', taskResource), false);
  await assert.rejects(() => decide('owner', 'project.invalid', project), /Unsupported project authorization action/);
  await assert.rejects(() => decide('owner', 'task.invalid', taskResource), /Unsupported task authorization action/);
  await assert.rejects(() => decide('owner', 'task.read', { type: 'other', id: 'x' }), /Unsupported authorization resource/);
});

test('task capabilities match policy actions for owner, editor, viewer and task owner', async () => {
  const cases = [
    ['owner', 'owner', 'owner', [true, true, true, true, true, true, true, true, true, true, true, true]],
    ['editor', 'editor', 'owner', [true, true, true, true, true, false, true, false, false, true, true, true]],
    ['viewer', 'viewer', 'owner', [true, true, false, false, false, false, false, false, false, false, false, true]],
    ['outsider', null, 'owner', [false, false, false, false, false, false, false, false, false, false, false, false]],
    ['project-owner', 'owner', 'creator', [true, true, true, true, true, false, true, false, false, true, true, true]],
  ];
  const keys = ['read', 'readComments', 'edit', 'transfer', 'move', 'detach', 'clearOwner', 'delete', 'restoreHistory', 'createComment', 'uploadAttachment', 'worklog'];
  const actions = ['task.read', 'task.comment.read', 'task.edit', 'task.transfer', 'task.move', 'task.detach', 'task.owner.clear', 'task.delete', 'task.history.restore', 'task.comment.create',
    'task.attachment.upload', 'worklog.create'];
  for (const [userId, role, taskOwner, expected] of cases) {
    const task = { id: 't1', user_id: taskOwner, owner_id: taskOwner, project_id: 'p1' };
    const q = { async query(sql, params) {
      if (sql === ACTIVE_USER_SQL) return { rows: [{ id: params[0] }] };
      if (sql === TASK_SQL) return { rows: [task] };
      if (sql === ROLE_SQL) return { rows: role ? [{ role }] : [] };
      return { rows: [] };
    } };
    const access = createProjectAccess(q);
    const resolvedRole = await access.taskRole(q, userId, task);
    const capabilities = access.taskCapabilities(resolvedRole, taskOwner === userId);
    assert.deepEqual(keys.map((key) => capabilities[key]), expected);
    for (let index = 0; index < keys.length; index += 1) {
      assert.equal(capabilities[keys[index]], await access.authorize(q, {
        userId, action: actions[index], resource: { type: 'task', id: task.id },
      }));
    }
  }
});

test('project access locks a task project before authorization checks', async () => {
  const calls = [];
  const projectLocks = [];
  let projectId = 'p1';
  const q = { async query(sql, params = []) {
    calls.push(sql);
    if (sql === TASK_SQL) return { rows: [{ id: 't1', project_id: projectId }] };
    if (sql === 'SELECT id FROM projects WHERE id = $1 FOR UPDATE') projectLocks.push(params[0]);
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
  calls.length = 0;
  projectId = 'p1';
  await access.lockTaskAccessTx(q, 't1');
  assert.deepEqual(calls.slice(0, 3), [
    'INSERT INTO task_lifecycle_locks (task_id) VALUES ($1) ON CONFLICT DO NOTHING',
    'SELECT task_id FROM task_lifecycle_locks WHERE task_id = $1 FOR UPDATE',
    TASK_SQL,
  ]);
  assert.deepEqual(projectLocks, ['p1']);
  await access.lockProjectTx(q, 'p3');
  assert.equal(calls.at(-1), 'SELECT id FROM projects WHERE id = $1 FOR UPDATE');
  assert.deepEqual(projectLocks, ['p1', 'p3']);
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

test('task comment repository uses distinct actions and rechecks parent write access', async () => {
  let deleteCount = 0;
  let canEdit = true;
  let commentParent = 't1';
  let reparentOnLock = false;
  const order = [];
  const writes = [];
  const db = { async transaction(fn) { return fn(this); }, async query(sql, params) {
    if (sql.startsWith('SELECT task_id FROM comments')) return { rows: params[0] === 'c1' ? [{ task_id: commentParent }] : [] };
    if (/^(INSERT INTO comments|UPDATE comments|DELETE FROM comments)/.test(sql)) writes.push(sql);
    if (sql.startsWith('UPDATE comments')) return { rows: params[1] === 'c1' && params[3] === commentParent ? [{ id: 'c1', task_id: commentParent, text: 'Updated', created_at: 'now' }] : [] };
    if (sql.startsWith('DELETE FROM comments')) return { rowCount: params[2] === commentParent ? deleteCount : 0 };
    return { rows: [] };
  } };
  const policy = { async authorize(_tx, request) { order.push(request.action); return canEdit; } };
  assert.throws(() => createCommentRepo(db), /requires the authorization policy/);
  const repo = createCommentRepo(db, { policy, async lockTaskAccessTx() {
    order.push('lock');
    if (reparentOnLock) { commentParent = 't2'; reparentOnLock = false; }
  } });
  canEdit = false;
  assert.equal(await repo.addComment('u1', 't1', { text: 'no access' }), null);
  assert.deepEqual(order.splice(0), ['lock', 'task.comment.create']);
  assert.deepEqual(writes, []);
  canEdit = true;
  assert.equal((await repo.addComment('u1', 't1', { text: 'hello', id: 'c1', createdAt: 'now' })).id, 'c1');
  assert.deepEqual(order.splice(0), ['lock', 'task.comment.create']);
  assert.equal(await repo.updateComment('u1', 'missing', { text: 'Updated' }), null);
  assert.deepEqual(order, []);
  canEdit = false;
  assert.equal(await repo.updateComment('u1', 'c1', { text: 'denied' }), null);
  assert.deepEqual(order.splice(0), ['lock', 'task.comment.update']);
  assert.equal(await repo.deleteComment('u1', 'c1'), false);
  assert.deepEqual(order.splice(0), ['lock', 'task.comment.delete']);
  assert.deepEqual(writes, ['INSERT INTO comments (id, task_id, user_id, text, created_at) VALUES ($1, $2, $3, $4, $5)']);
  canEdit = true;
  assert.equal((await repo.updateComment('u1', 'c1', { text: 'Updated' })).taskId, 't1');
  assert.deepEqual(order.splice(0), ['lock', 'task.comment.update']);
  assert.equal(await repo.deleteComment('u1', 'c1'), false);
  assert.deepEqual(order.splice(0), ['lock', 'task.comment.delete']);
  deleteCount = 1;
  assert.equal(await repo.deleteComment('u1', 'c1'), true);
  assert.deepEqual(order.splice(0), ['lock', 'task.comment.delete']);
  reparentOnLock = true;
  assert.equal(await repo.updateComment('u1', 'c1', { text: 'stale parent' }), null);
  assert.deepEqual(order.splice(0), ['lock', 'task.comment.update']);
  commentParent = 't1';
  reparentOnLock = true;
  assert.equal(await repo.deleteComment('u1', 'c1'), false);
  assert.deepEqual(order.splice(0), ['lock', 'task.comment.delete']);
  reparentOnLock = false;
  commentParent = 't1';
  await assert.rejects(() => repo.addComment('u1', 't1', { text: '' }), /Leerer Kommentar/);
  await assert.rejects(() => repo.updateComment('u1', 'c1', { text: '' }), /Leerer Kommentar/);
});
