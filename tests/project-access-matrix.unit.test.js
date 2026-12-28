'use strict';

/** Exhaustive role/action matrix for the shared project and task policy. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectAccess, PROJECT_ACTIONS, TASK_ACTIONS, SYSTEM_ACTIONS } = require('../server/services/project-access');

const projectMemberActions = ['project.read', 'project.pages.read', 'project.comment.read', 'project.comment.create'];
const taskMemberActions = ['task.read', 'task.history.read', 'task.comment.read', 'worklog.create', 'worklog.update', 'worklog.delete'];
const taskOwnerOnlyActions = ['task.history.restore', 'task.detach', 'task.delete'];

function expectedProjectAccess(role, action) {
  if (projectMemberActions.includes(action)) return role !== null;
  if (action === 'project.manage') return role === 'owner';
  if (['project.editTasks', 'project.description.update', 'project.pages.write', 'project.attachment.upload',
    'project.comment.update', 'project.comment.delete'].includes(action)) return role === 'owner' || role === 'editor';
  throw new Error(`Missing project matrix expectation for ${action}`);
}

function expectedTaskAccess(role, isTaskOwner, action) {
  if (taskOwnerOnlyActions.includes(action)) return isTaskOwner;
  if (isTaskOwner) return true;
  if (taskMemberActions.includes(action)) return role !== null;
  if (['task.edit', 'task.move', 'task.transfer', 'task.owner.clear', 'task.attachment.upload',
    'task.comment.create', 'task.comment.update', 'task.comment.delete', 'subtask.create',
    'subtask.update', 'subtask.delete', 'subtask.reorder'].includes(action)) return role === 'owner' || role === 'editor';
  throw new Error(`Missing task matrix expectation for ${action}`);
}

test('shared policy matches every system/project/task role and action matrix cell', async () => {
  const actors = [
    ['project-owner', 'owner', true], ['project-editor', 'editor', false],
    ['project-viewer', 'viewer', false], ['outsider', null, false],
    ['project-owner-not-task-owner', 'owner', false], ['viewer-task-owner', 'viewer', true],
    ['detached-task-owner', null, true],
  ];
  for (const [userId, authType, actorRole] of [
    ['cookie-admin', 'cookie', 'admin'], ['token-admin', 'token', 'admin'], ['cookie-member', 'cookie', 'member'],
  ]) await assertSystemMatrix(createProjectAccess({}), userId, authType, actorRole);
  for (const [userId, role, isTaskOwner] of actors) {
    const task = { id: 't1', user_id: 'creator', owner_id: isTaskOwner ? userId : 'another', project_id: 'p1' };
    const q = { async query(sql) {
      if (sql === 'SELECT id FROM users WHERE id = $1 AND is_active = TRUE AND deleted_at IS NULL FOR SHARE') return { rows: [{ id: userId }] };
      if (sql.startsWith('SELECT role FROM project_members')) return { rows: role ? [{ role }] : [] };
      if (sql.startsWith('SELECT id, user_id, owner_id, project_id FROM tasks')) return { rows: [task] };
      return { rows: [] };
    } };
    const access = createProjectAccess(q);
    await assertProjectMatrix(access, q, userId, role);
    await assertTaskMatrix(access, q, userId, role, isTaskOwner);
  }
});

async function assertProjectMatrix(access, q, userId, role) {
  for (const action of PROJECT_ACTIONS) {
    assert.equal(await access.authorize(q, {
      userId, action, resource: { type: 'project', id: 'p1' },
    }), expectedProjectAccess(role, action), `${userId}: ${action}`);
  }
}

async function assertSystemMatrix(access, userId, authType, actorRole) {
  for (const action of SYSTEM_ACTIONS) {
    assert.equal(await access.authorize({}, {
      userId, action, authType, actorRole, resource: { type: 'system', id: 'system' },
    }), authType === 'cookie' && actorRole === 'admin', `${userId}: ${action}`);
  }
}

async function assertTaskMatrix(access, q, userId, role, isTaskOwner) {
  for (const action of TASK_ACTIONS) {
    assert.equal(await access.authorize(q, {
      userId, action, resource: { type: 'task', id: 't1' },
    }), expectedTaskAccess(role, isTaskOwner, action), `${userId}: ${action}`);
  }
}
