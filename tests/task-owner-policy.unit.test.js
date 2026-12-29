'use strict';

/** Task-owner policy exceptions for shared-project members. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectAccess } = require('../server/services/project-access');

test('task owner retains task actions with viewer project membership', async () => {
  const task = { id: 't1', user_id: 'creator', owner_id: 'viewer', project_id: 'p1' };
  const q = { async query(sql) {
    if (sql === 'SELECT id FROM users WHERE id = $1 AND is_active = TRUE AND deleted_at IS NULL FOR SHARE') return { rows: [{ id: 'viewer' }] };
    if (sql === 'SELECT id, user_id, owner_id, project_id FROM tasks WHERE id = $1') return { rows: [task] };
    if (sql === 'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2') return { rows: [{ role: 'viewer' }] };
    return { rows: [] };
  } };
  const policy = createProjectAccess(q);
  assert.equal(await policy.roleFor(q, 'viewer', 'p1'), 'viewer');
  assert.equal(await policy.taskRole(q, 'viewer', task), 'owner');
  const actions = [
    'task.read', 'task.history.read', 'task.history.restore', 'task.comment.read', 'task.edit', 'task.move',
    'task.detach', 'task.transfer', 'task.owner.clear', 'task.delete', 'task.comment.create', 'task.comment.update',
    'task.comment.delete', 'task.attachment.upload', 'worklog.create', 'worklog.update', 'worklog.delete',
    'subtask.create', 'subtask.update', 'subtask.delete', 'subtask.reorder',
  ];
  for (const action of actions) {
    assert.equal(await policy.authorize(q, { userId: 'viewer', action, resource: { type: 'task', id: 't1' } }), true, action);
  }
  assert.deepEqual(Object.values(policy.taskCapabilities('owner', true)), Array(12).fill(true));
});
