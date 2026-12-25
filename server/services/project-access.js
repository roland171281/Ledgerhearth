'use strict';

/** Project membership and task-owner access helpers used by repository checks. */
function createProjectAccess(db) {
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

  async function lockProjectTx(q, projectId) {
    await q.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
  }

  async function taskRole(q, userId, task) {
    const ownerId = task.owner_id || task.user_id;
    if (ownerId === userId) return 'owner';
    if (!task.project_id) return null;
    return roleFor(q, userId, task.project_id);
  }

  async function canReadProject(q, userId, projectId) {
    return !!(await roleFor(q, userId, projectId));
  }
  async function canEditProjectTasks(q, userId, projectId) {
    const role = await roleFor(q, userId, projectId);
    return role === 'owner' || role === 'editor';
  }
  async function canManageProject(q, userId, projectId) {
    return (await roleFor(q, userId, projectId)) === 'owner';
  }
  async function canReadTask(q, userId, taskId) {
    const task = await taskRow(q, taskId);
    return !!task && !!(await taskRole(q, userId, task));
  }
  async function canEditTask(q, userId, taskId) {
    const task = await taskRow(q, taskId);
    if (!task) return false;
    const role = await taskRole(q, userId, task);
    return role === 'owner' || role === 'editor';
  }
  async function canDeleteTask(q, userId, taskId) {
    const task = await taskRow(q, taskId);
    return !!task && (task.owner_id || task.user_id) === userId;
  }
  async function canTransferTask(q, userId, taskId) {
    const task = await taskRow(q, taskId);
    if (!task) return false;
    const role = await taskRole(q, userId, task);
    return role === 'owner' || role === 'editor';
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
    roleFor, projectIdsFor, taskRow, taskRole,
    canReadProject, canEditProjectTasks, canManageProject, lockTaskProjectTx, lockProjectTx,
    canReadTask, canEditTask, canDeleteTask, canTransferTask,
    membersFor,
  };
}
module.exports = { createProjectAccess };
