'use strict';

/** @type {readonly string[]} Actions authorized against project resources. */
const PROJECT_ACTIONS = Object.freeze([
  'project.read', 'project.pages.read', 'project.comment.read', 'project.editTasks', 'project.manage',
  'project.attachment.upload', 'project.description.update', 'project.pages.write',
  'project.comment.create', 'project.comment.update', 'project.comment.delete',
]);
/** @type {readonly string[]} Actions authorized against task resources. */
const TASK_ACTIONS = Object.freeze([
  'task.read', 'task.history.read', 'task.history.restore', 'task.comment.read', 'task.edit', 'task.move',
  'task.detach', 'task.transfer', 'task.owner.clear', 'task.delete', 'worklog.create', 'worklog.update',
  'worklog.delete', 'task.attachment.upload', 'task.comment.create', 'task.comment.update',
  'task.comment.delete', 'subtask.create', 'subtask.update', 'subtask.delete', 'subtask.reorder',
]);
/** @type {readonly string[]} Actions restricted to cookie-authenticated admins. */
const SYSTEM_ACTIONS = Object.freeze([
  'system.admin.access', 'system.account.recover', 'system.backup.configure', 'system.backup.read', 'system.backup.start',
]);

/**
 * Creates shared project membership and task-owner access helpers.
 * @param {object} db Query-capable database handle.
 * @returns {object} Project and task authorization policy methods.
 */
function createProjectAccess(db) {
  async function actorIsActive(q, userId) {
    const result = await q.query(
      'SELECT id FROM users WHERE id = $1 AND is_active = TRUE AND deleted_at IS NULL FOR SHARE', [userId]
    );
    return result.rows.length > 0;
  }

  /**
   * Builds the shared SQL predicate for task visibility.
   * @param {string} [taskAlias='t'] Internal task table alias.
   * @returns {string} SQL predicate using the actor in parameter $1.
   * @throws {TypeError} When the SQL alias is unsafe.
   */
  function taskVisibilityPredicate(taskAlias = 't') {
    if (!/^[a-z][a-z0-9_]*$/i.test(taskAlias)) {
      throw new TypeError('Task visibility requires a safe SQL alias.');
    }
    return `(COALESCE(${taskAlias}.owner_id, ${taskAlias}.user_id) = $1 OR EXISTS (
      SELECT 1 FROM project_members pm
      WHERE pm.project_id = ${taskAlias}.project_id AND pm.user_id = $1
    ))`;
  }

  /**
   * Builds the shared SQL predicate for current project membership.
   * @param {string} [projectAlias='p'] Internal project table alias.
   * @param {string} [idColumn='id'] Project ID column on that alias.
   * @returns {string} SQL predicate using the actor in parameter $1.
   * @throws {TypeError} When either SQL identifier is unsafe.
   */
  function projectMembershipPredicate(projectAlias = 'p', idColumn = 'id') {
    if (!/^[a-z][a-z0-9_]*$/i.test(projectAlias) || !/^[a-z][a-z0-9_]*$/i.test(idColumn)) {
      throw new TypeError('Project visibility requires safe SQL identifiers.');
    }
    return `EXISTS (SELECT 1 FROM project_members pm
      WHERE pm.project_id = ${projectAlias}.${idColumn} AND pm.user_id = $1)`;
  }

  function projectRoleAllows(role, action) {
    if (action === 'project.read' || action === 'project.pages.read' ||
        action === 'project.comment.read' || action === 'project.comment.create') return !!role;
    if (action === 'project.manage') return role === 'owner';
    return role === 'owner' || role === 'editor';
  }

  function taskRoleAllows(role, action, isTaskOwner) {
    if (action === 'task.read' || action === 'task.history.read' || action === 'task.comment.read') return !!role;
    if (action.startsWith('worklog.')) return !!role;
    if (action === 'task.delete' || action === 'task.detach' || action === 'task.history.restore') return isTaskOwner === true;
    return role === 'owner' || role === 'editor';
  }

  /**
   * Builds presentation capabilities from the same project role rules used by authorize.
   * @param {string|null} role Current membership role.
   * @returns {{read: boolean, readComments: boolean, readPages: boolean, editTasks: boolean, manage: boolean, updateDescription: boolean, writePages: boolean}} UI capabilities.
   */
  function projectCapabilities(role) {
    return {
      read: projectRoleAllows(role, 'project.read'),
      readComments: projectRoleAllows(role, 'project.comment.read'),
      readPages: projectRoleAllows(role, 'project.pages.read'),
      editTasks: projectRoleAllows(role, 'project.editTasks'),
      manage: projectRoleAllows(role, 'project.manage'),
      updateDescription: projectRoleAllows(role, 'project.description.update'),
      writePages: projectRoleAllows(role, 'project.pages.write'),
    };
  }

  /**
   * Builds task capabilities from the same rules used by authorize.
   * @param {string|null} role Current task/project access role.
   * @param {boolean} isTaskOwner Whether the actor owns the task itself.
   * @returns {{read: boolean, readComments: boolean, edit: boolean, transfer: boolean, move: boolean, detach: boolean, clearOwner: boolean, delete: boolean, restoreHistory: boolean, createComment: boolean, uploadAttachment: boolean, worklog: boolean}} UI capabilities.
   */
  function taskCapabilities(role, isTaskOwner) {
    return {
      read: taskRoleAllows(role, 'task.read', isTaskOwner),
      readComments: taskRoleAllows(role, 'task.comment.read', isTaskOwner),
      edit: taskRoleAllows(role, 'task.edit', isTaskOwner),
      transfer: taskRoleAllows(role, 'task.transfer', isTaskOwner),
      move: taskRoleAllows(role, 'task.move', isTaskOwner),
      detach: taskRoleAllows(role, 'task.detach', isTaskOwner),
      clearOwner: taskRoleAllows(role, 'task.owner.clear', isTaskOwner),
      delete: taskRoleAllows(role, 'task.delete', isTaskOwner),
      restoreHistory: taskRoleAllows(role, 'task.history.restore', isTaskOwner),
      createComment: taskRoleAllows(role, 'task.comment.create', isTaskOwner),
      uploadAttachment: taskRoleAllows(role, 'task.attachment.upload', isTaskOwner),
      worklog: taskRoleAllows(role, 'worklog.create', isTaskOwner),
    };
  }

  async function roleFor(q, userId, projectId) {
    if (!userId || !projectId) return null;
    const r = await q.query(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
      [projectId, userId]
    );
    return r.rows[0] ? r.rows[0].role : null;
  }

  async function projectIdsFor(q, userId) {
    const r = await q.query('SELECT project_id FROM project_members WHERE user_id = $1', [userId]);
    return r.rows.map((row) => row.project_id);
  }

  async function taskRow(q, taskId) {
    const r = await q.query(
      'SELECT id, user_id, owner_id, project_id FROM tasks WHERE id = $1',
      [taskId]
    );
    return r.rows[0] || null;
  }

  async function lockTaskProjectTx(q, taskId, additionalProjectId = null) {
    const task = await taskRow(q, taskId);
    // Stable ordering prevents deadlocks when tasks move between projects concurrently.
    const projectIds = [...new Set([task?.project_id, additionalProjectId].filter(Boolean).map(String))].sort();
    for (const projectId of projectIds) {
      await q.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
    }
    return task;
  }

  async function lockTaskLifecycleTx(q, taskId) {
    await q.query(
      'INSERT INTO task_lifecycle_locks (task_id) VALUES ($1) ON CONFLICT DO NOTHING',
      [taskId]
    );
    await q.query('SELECT task_id FROM task_lifecycle_locks WHERE task_id = $1 FOR UPDATE', [taskId]);
  }

  async function lockTaskAccessTx(q, taskId, additionalProjectId = null) {
    await lockTaskLifecycleTx(q, taskId);
    await lockTaskProjectTx(q, taskId, additionalProjectId);
  }

  async function lockProjectTx(q, projectId) {
    await q.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
  }

  async function taskRole(q, userId, task) {
    const ownerId = task.owner_id || task.user_id;
    if (ownerId === userId) return 'owner';
    if (!task.project_id) return null;
    return roleFor(q, userId, task.project_id);
  }

  /**
   * Resolve a project/task capability from the shared action policy.
   * @param {object} q Query-capable database handle or transaction.
   * @param {{userId: string, action: string, resource: {type: string, id: string}, authType?: string, actorRole?: string}} request Policy request.
   * @returns {Promise<boolean>} Whether the actor has the requested capability.
   * @throws {TypeError} When the resource or action is not part of this policy.
   */
  async function authorize(q, { userId, action, resource, authType, actorRole } = {}) {
    if (!userId || !resource?.id) return false;
    if (resource.type === 'system') {
      if (!SYSTEM_ACTIONS.includes(action)) {
        throw new TypeError(`Unsupported system authorization action: ${action}`);
      }
      return authType === 'cookie' && actorRole === 'admin';
    }
    if (resource.type === 'project') {
      if (!PROJECT_ACTIONS.includes(action)) {
        throw new TypeError(`Unsupported project authorization action: ${action}`);
      }
      if (!(await actorIsActive(q, userId))) return false;
      const role = await roleFor(q, userId, resource.id);
      return projectRoleAllows(role, action);
    }
    if (resource.type === 'task') {
      if (!TASK_ACTIONS.includes(action)) {
        throw new TypeError(`Unsupported task authorization action: ${action}`);
      }
      if (!(await actorIsActive(q, userId))) return false;
      const task = await taskRow(q, resource.id);
      if (!task) return false;
      const role = await taskRole(q, userId, task);
      const isTaskOwner = (task.owner_id || task.user_id) === userId;
      return taskRoleAllows(role, action, isTaskOwner);
    }
    throw new TypeError(`Unsupported authorization resource: ${resource.type}`);
  }
  const projectDecision = (action) => (q, userId, projectId) =>
    authorize(q, { userId, action, resource: { type: 'project', id: projectId } });
  const canReadProject = projectDecision('project.read');
  const canEditProjectTasks = projectDecision('project.editTasks');
  const canManageProject = projectDecision('project.manage');
  async function canReadTask(q, userId, taskId) {
    return authorize(q, { userId, action: 'task.read', resource: { type: 'task', id: taskId } });
  }
  async function canEditTask(q, userId, taskId) {
    return authorize(q, { userId, action: 'task.edit', resource: { type: 'task', id: taskId } });
  }
  async function canDeleteTask(q, userId, taskId) {
    return authorize(q, { userId, action: 'task.delete', resource: { type: 'task', id: taskId } });
  }
  async function canTransferTask(q, userId, taskId) {
    return authorize(q, { userId, action: 'task.transfer', resource: { type: 'task', id: taskId } });
  }
  async function membersFor(q, projectId) {
    const r = await q.query(
      `SELECT pm.user_id, pm.role, pm.created_at, u.username, u.display_name
       FROM project_members pm JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = $1
       ORDER BY CASE pm.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, u.username`,
      [projectId]
    );
    return r.rows.map((row) => ({
      id: row.user_id, role: row.role, username: row.username,
      displayName: row.display_name || row.username, createdAt: row.created_at,
    }));
  }
  return {
    authorize, roleFor, projectIdsFor, taskRow, taskRole,
    canReadProject, canEditProjectTasks, canManageProject, lockTaskProjectTx, lockTaskAccessTx, lockProjectTx,
    canReadTask, canEditTask, canDeleteTask, canTransferTask,
    taskVisibilityPredicate,
    projectMembershipPredicate,
    membersFor,
    projectCapabilities,
    taskCapabilities,
  };
}
module.exports = { createProjectAccess, PROJECT_ACTIONS, TASK_ACTIONS, SYSTEM_ACTIONS };
