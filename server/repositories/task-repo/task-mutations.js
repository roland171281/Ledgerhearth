'use strict';

/**
 * Create, update, and delete task records and their related state.
 */

function installTaskMutations(__ctx) {
  
  
    async function createTask(userId, input = {}, actor = 'system') {
      const id = input.id ? String(input.id) : __ctx.uid('t');
      const list = __ctx.LISTS.has(input.list) ? input.list : 'inbox';
      const done = !!input.done || list === 'done';
      const createdAt = input.createdAt || new Date().toISOString();
      const completedAt = done ? (input.completedAt || new Date().toISOString()) : null;
      const prevList = input.prevList !== undefined
        ? (input.prevList ? String(input.prevList) : null)
        : (list === 'working' ? 'backlog' : list);
      const title = String(input.title || '');
      const waitingFor = String(input.waitingFor || '');
      const due = String(input.due || '');
      const note = String(input.note || '');
      const priority = __ctx.clampPriority(input.priority);
      const tagList = __ctx.normTags(input.tags);
  
      await __ctx.db.transaction(async (tx) => {
        if (input.id) {
          await __ctx.lockTaskLifecycleTx(tx, id);
          const retired = await tx.query(
            "SELECT id FROM task_history WHERE task_id = $1 AND action = 'delete' LIMIT 1",
            [id]
          );
          if (retired.rows[0]) {
            throw new __ctx.HttpError(409, __ctx.ERROR_CODES.TASK_ID_RESERVED,
              'Task ID belongs to a retained task lifecycle');
          }
        }
        // Only active, owned projects may receive a task (no-op without projectId;
        // legacy clients that never send projectId keep working unchanged).
        const projectId = await __ctx.assertAssignable(tx, userId, input.projectId);
        await tx.query(
          `INSERT INTO tasks (id, user_id, owner_id, title, list, done, created_at, completed_at, waiting_for, due, note, priority, prev_list, project_id)
           VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [id, userId, title, list, done, createdAt, completedAt, waitingFor, due, note, priority, prevList, projectId]
        );
        await __ctx.links?.syncSource(tx, { sourceType: 'task', sourceId: id, userId, content: note });
  
        await __ctx.tags.replaceTaskLabels(tx, id, tagList);
  
        if (Array.isArray(input.subtasks)) {
          for (let i = 0; i < input.subtasks.length; i++) {
            const s = input.subtasks[i];
            await tx.query(
              `INSERT INTO subtasks (id, task_id, user_id, title, done, note, position)
               VALUES ($1, $2, $3, $4, $5, $6, $7)`,
              [s.id ? String(s.id) : __ctx.uid('s'), id, userId, String(s.title || ''), !!s.done, String(s.note || ''), i]
            );
          }
        }
  
        if (Array.isArray(input.comments)) {
          for (const c of input.comments) {
            const text = String(c.text || '').trim();
            if (!text) continue;
            await tx.query(
              `INSERT INTO comments (id, task_id, user_id, text, created_at)
               VALUES ($1, $2, $3, $4, $5)`,
              [c.id ? String(c.id) : __ctx.uid('c'), id, userId, text, c.createdAt || new Date().toISOString()]
            );
          }
        }
  
        if (Array.isArray(input.workDays)) {
          const hrsMap = input.workHours || {};
          for (const d of input.workDays) {
            if (!__ctx.DATE_RE.test(String(d))) continue;
            await tx.query(
              `INSERT INTO work_logs (user_id, task_id, work_date, hours, task_title)
               VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
              [userId, id, d, __ctx.clampHours(hrsMap[d] || 0), title]
            );
          }
        }
  
        const newSnap = await __ctx.history.buildTaskSnapshotTx(tx, userId, id);
        await __ctx.history.recordHistoryTx(tx, { userId, taskId: id, actor, action: 'create', oldSnap: null, newSnap });
      });
  
      return __ctx.getTaskById(userId, id);
    }
  
  
  
    async function getTaskById(userId, taskId) {
      const state = await __ctx.getState(userId);
      return state.tasks.find((t) => t.id === taskId) || null;
    }

    async function assertActiveProjectOwner(q, projectId, ownerId) {
      const result = await q.query(
        `SELECT 1
         FROM projects p
         JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
         JOIN users u ON u.id = pm.user_id
         WHERE p.id = $1 AND p.status = 'active'
           AND u.is_active = TRUE AND u.deleted_at IS NULL`,
        [projectId, ownerId]
      );
      if (!result.rows[0]) {
        throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR,
          'Task owner must be an active member of an active destination project');
      }
    }
  
  
  
    async function updateTask(userId, taskId, patch = {}, actor = 'system') {
      let transferredOwner = null;
      let changedProjectAssociation = false;
      return __ctx.db.transaction(async (tx) => {
        await __ctx.lockTaskAccessTx(tx, taskId, patch.projectId);
        if (!(await __ctx.access.authorize(tx, {
          userId, action: 'task.edit', resource: { type: 'task', id: taskId },
        }))) return null;
        const oldSnap = await __ctx.history.buildTaskSnapshotTx(tx, userId, taskId);
        if (!oldSnap) return null;
        const task = await __ctx.access.taskRow(tx, taskId);
        const currentOwnerId = task.owner_id || task.user_id;
  
        const sets = ['updated_at = NOW()'];
        const vals = [];
        const addSet = (col, val) => {
          vals.push(val);
          sets.push(`${col} = $${vals.length}`);
        };
  
        if (patch.title !== undefined) addSet('title', String(patch.title));
        if (patch.list !== undefined) {
          if (!__ctx.LISTS.has(patch.list)) throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Unbekannte Liste: ' + patch.list);
          addSet('list', patch.list);
        }
        if (patch.done !== undefined) addSet('done', !!patch.done);
        if (patch.completedAt !== undefined) addSet('completed_at', patch.completedAt || null);
        if (patch.waitingFor !== undefined) addSet('waiting_for', String(patch.waitingFor));
        if (patch.due !== undefined) addSet('due', String(patch.due));
        if (patch.note !== undefined) {
          const submitted = String(patch.note);
          const restored = __ctx.preservation?.restore(
            userId, `task:${taskId}:note`, submitted, patch.notePreservationToken
          );
          addSet('note', typeof restored === 'string' ? restored : submitted);
        }
        if (patch.priority !== undefined) addSet('priority', __ctx.clampPriority(patch.priority));
        if (patch.prevList !== undefined) addSet('prev_list', patch.prevList ? String(patch.prevList) : null);
        if (patch.projectId !== undefined) {
          const requestedProjectId = patch.projectId ? String(patch.projectId) : null;
          if (requestedProjectId !== (task.project_id || null)) {
            changedProjectAssociation = true;
            const action = requestedProjectId ? 'task.move' : 'task.detach';
            const allowed = await __ctx.access.authorize(tx, {
              userId, action, resource: { type: 'task', id: taskId },
            });
            if (!allowed) {
              if (!requestedProjectId) {
                throw new __ctx.HttpError(403, __ctx.ERROR_CODES.FORBIDDEN,
                  'Only the task owner may detach a project task');
              }
              return null;
            }
            // Validate only a changed association; unchanged legacy projects remain editable.
            const projectId = await __ctx.assertAssignable(tx, userId, requestedProjectId);
            addSet('project_id', projectId);
          }
        }
        if (patch.ownerId !== undefined) {
          const nextOwner = patch.ownerId ? String(patch.ownerId) : null;
          const action = nextOwner ? 'task.transfer' : 'task.owner.clear';
          if (!(await __ctx.access.authorize(tx, {
            userId, action, resource: { type: 'task', id: taskId },
          }))) {
            throw new __ctx.HttpError(403, __ctx.ERROR_CODES.PROJECT_FORBIDDEN, 'Keine Berechtigung zum Übertragen dieser Aufgabe');
          }
          const finalProjectId = patch.projectId !== undefined
            ? (patch.projectId ? String(patch.projectId) : null) : task.project_id;
          const finalOwnerId = nextOwner || task.user_id;
          if (!finalProjectId && finalOwnerId !== currentOwnerId) {
            throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR,
              'Detached tasks cannot be transferred to another owner');
          }
          if (finalProjectId) await assertActiveProjectOwner(tx, finalProjectId, finalOwnerId);
          addSet('owner_id', nextOwner);
          if (nextOwner) transferredOwner = nextOwner;
        }

        if (changedProjectAssociation && patch.ownerId === undefined) {
          const finalProjectId = patch.projectId ? String(patch.projectId) : null;
          if (finalProjectId) await assertActiveProjectOwner(tx, finalProjectId, currentOwnerId);
        }
  
        if (sets.length > 1) {
          vals.push(taskId);
          await tx.query(
            `UPDATE tasks SET ${sets.join(', ')} WHERE id = $${vals.length}`,
            vals
          );
        }
  
        if (patch.tags !== undefined) {
          await __ctx.tags.replaceTaskLabels(tx, taskId, __ctx.normTags(patch.tags));
        }
  
        if (patch.note !== undefined) {
          await __ctx.links?.syncSource(tx, {
            sourceType: 'task', sourceId: taskId, userId,
            content: String(patch.note), previousContent: oldSnap.note || '',
          });
        }

        const newSnap = await __ctx.history.buildTaskSnapshotTx(tx, userId, taskId);
        await __ctx.history.recordHistoryTx(tx, { userId, taskId, actor, action: 'update', oldSnap, newSnap });
  
        return transferredOwner ? { id: taskId, ownerId: transferredOwner, ok: true } : taskId;
      }).then(async (result) => {
        if (!result) return null;
        if (typeof result === 'string') {
          const task = await __ctx.getTaskById(userId, result);
          if (!task && changedProjectAssociation) return { id: taskId, ok: true };
          return task;
        }
        return result;
      });
    }
  
  
  
    async function deleteTask(userId, taskId, actor = 'system') {
      return __ctx.db.transaction(async (tx) => {
        await __ctx.lockTaskAccessTx(tx, taskId);
        if (!(await __ctx.access.authorize(tx, {
          userId, action: 'task.delete', resource: { type: 'task', id: taskId },
        }))) return false;
        const oldSnap = await __ctx.history.buildTaskSnapshotTx(tx, userId, taskId);
        if (!oldSnap) return false;
        const r = await tx.query('DELETE FROM tasks WHERE id = $1', [taskId]);
        if (r.rowCount > 0) {
          await __ctx.links?.cleanupObject(tx, 'task', taskId);
          await __ctx.history.recordHistoryTx(tx, { userId, taskId, actor, action: 'delete', oldSnap, newSnap: null });
          return true;
        }
        return false;
      });
    }

  return { createTask, getTaskById, updateTask, deleteTask };
}

module.exports = { installTaskMutations };
