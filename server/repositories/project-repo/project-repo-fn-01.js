'use strict';

/**
 * Factory module createProjectRepo: functions (project-repo-fn-01).
 */

const { lockMembershipUsers, requireActiveActor } = require('../membership-lock');

function installProjectRepoFn01(__ctx) {
    async function findActiveByName(q, userId, name, excludeId = null) {
      const r = await q.query(
        `SELECT id FROM projects
         WHERE user_id = $1 AND status = 'active' AND LOWER(name) = LOWER($2)
           AND ($3::text IS NULL OR id <> $3)`,
        [userId, name, excludeId]
      );
      return r.rows[0] || null;
    }
  
  
  
    async function roleInTx(tx, userId, projectId) {
      return __ctx.access.roleFor(tx, userId, projectId);
    }

    async function assertCanManageProjectTx(tx, userId, projectId, message) {
      const resource = { type: 'project', id: projectId };
      if (!(await __ctx.access.authorize(tx, { userId, action: 'project.read', resource }))) {
        throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
      }
      if (!(await __ctx.access.authorize(tx, { userId, action: 'project.manage', resource }))) {
        throw __ctx.forbidden(message);
      }
    }
  
  
  
    async function getProjectInTx(tx, userId, projectId) {
      const r = await tx.query(
        `${__ctx.PROJECT_SELECT} WHERE p.id = $2 GROUP BY p.id, pm.role`,
        [userId, projectId]
      );
      const project = __ctx.mapProjectRow(r.rows[0]);
      if (project) {
        project.capabilities = __ctx.access.projectCapabilities(project.role);
        project.members = await __ctx.access.membersFor(tx, projectId);
      }
      return project;
    }
  
  
  
    async function assertAssignable(q, userId, projectId) {
      if (projectId === undefined || projectId === null || projectId === '') return null;
      const pid = String(projectId);
      await __ctx.access.lockProjectTx(q, pid);
      const resource = { type: 'project', id: pid };
      if (!(await __ctx.access.authorize(q, { userId, action: 'project.read', resource }))) {
        throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
      }
      if (!(await __ctx.access.authorize(q, { userId, action: 'project.editTasks', resource }))) {
        throw __ctx.forbidden('Keine Berechtigung, Aufgaben zuzuordnen');
      }
      const r = await q.query('SELECT status FROM projects WHERE id = $1', [pid]);
      if (!r.rows[0]) throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
      if (r.rows[0].status !== 'active') {
        throw new __ctx.HttpError(409, __ctx.ERROR_CODES.PROJECT_NOT_ACTIVE, 'Aufgaben können nur aktiven Projekten zugeordnet werden');
      }
      return pid;
    }
  
  
    /**
     * Keeps a restored task detached when its former project cannot accept it.
     * @param {object} q Query-capable database handle or transaction.
     * @param {string} userId Current restoring actor.
     * @param {string|null} projectId Snapshot project ID.
     * @returns {Promise<string|null>} Active assignable project ID, or null when it must be detached.
     * @throws {Error} Unexpected database or policy errors.
     */
    async function assignableProjectId(q, userId, projectId) {
      if (!projectId) return null;
      try {
        return await __ctx.assertAssignable(q, userId, projectId);
      } catch (error) {
        const detachCodes = [
          __ctx.ERROR_CODES.NOT_FOUND,
          __ctx.ERROR_CODES.PROJECT_FORBIDDEN,
          __ctx.ERROR_CODES.PROJECT_NOT_ACTIVE,
        ];
        if (detachCodes.includes(error?.code)) return null;
        throw error;
      }
    }
  
  
  
    async function listProjects(userId) {
      const r = await __ctx.db.query(
        `${__ctx.PROJECT_SELECT} GROUP BY p.id, pm.role
         ORDER BY p.sort_order ASC, p.created_at ASC, p.id ASC`,
        [userId]
      );
      const rows = r.rows.map(__ctx.mapProjectRow);
      for (const project of rows) {
        project.capabilities = __ctx.access.projectCapabilities(project.role);
        project.members = await __ctx.access.membersFor(__ctx.db, project.id);
      }
      return rows;
    }
  
  
  
    async function getProject(userId, projectId) {
      const r = await __ctx.db.query(
        `${__ctx.PROJECT_SELECT} WHERE p.id = $2 GROUP BY p.id, pm.role`,
        [userId, projectId]
      );
      const project = __ctx.mapProjectRow(r.rows[0]);
      if (project) {
        project.capabilities = __ctx.access.projectCapabilities(project.role);
        project.members = await __ctx.access.membersFor(__ctx.db, projectId);
      }
      return project;
    }
  
  
  
    async function createProject(userId, input = {}, actor = 'system') {
      const name = __ctx.cleanName(input.name);
      const color = __ctx.cleanColor(input.color);
      const icon = String(input.icon || '').trim();
      const description = __ctx.cleanDescription(input.description);
      const sortOrder = Number.isFinite(Number(input.sortOrder)) ? Math.trunc(Number(input.sortOrder)) : 0;
      const id = __ctx.uid('p');
      try {
        return await __ctx.db.transaction(async (tx) => {
          await lockMembershipUsers(tx, [userId]);
          await requireActiveActor(tx, userId);
          if (await __ctx.findActiveByName(tx, userId, name)) throw __ctx.nameTakenError();
          await tx.query(
            `INSERT INTO projects (id, user_id, name, color, icon, description, status, sort_order)
             VALUES ($1, $2, $3, $4, $5, $6, 'active', $7)`,
            [id, userId, name, color, icon, description, sortOrder]
          );
          await tx.query(
            `INSERT INTO project_members (project_id, user_id, role, added_by, created_at)
             VALUES ($1, $2, 'owner', $2, $3)`,
            [id, userId, new Date().toISOString()]
          );
          await __ctx.links?.syncSource(tx, {
            sourceType: 'project', sourceId: id, userId, content: description,
          });
          const created = await __ctx.getProjectInTx(tx, userId, id);
          if (__ctx.journal) {
            await __ctx.journal.recordProjectHistoryTx(tx, {
              userId, projectId: id, actor, action: 'create', newSnap: __ctx.journal.projectSnapshot(created),
            });
          }
          return created;
        });
      } catch (err) {
        if (__ctx.isUniqueViolation(err)) throw __ctx.nameTakenError();
        throw err;
      }
    }
  
  
  
    async function updateProject(userId, projectId, patch = {}, actor = 'system') {
      try {
        return await __ctx.db.transaction(async (tx) => {
          await __ctx.access.lockProjectTx(tx, projectId);
          const resource = { type: 'project', id: projectId };
          if (!(await __ctx.access.authorize(tx, { userId, action: 'project.read', resource }))) return null;
          const allowedFields = new Set(['name', 'color', 'icon', 'description', 'sortOrder']);
          if (Object.keys(patch).some((field) => !allowedFields.has(field))) {
            throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Unbekanntes Projektfeld');
          }
          const ownerFields = ['name', 'color', 'icon', 'sortOrder'];
          const changesOwnerField = ownerFields.some((field) => patch[field] !== undefined);
          const action = changesOwnerField ? 'project.manage' : 'project.description.update';
          const canUpdate = await __ctx.access.authorize(tx, { userId, action, resource });
          if (!canUpdate) throw __ctx.forbidden('Editors may update only the project description');
          const curR = await tx.query('SELECT * FROM projects WHERE id = $1', [projectId]);
          const cur = curR.rows[0];
          if (!cur) return null;
          const oldProject = __ctx.journal ? await __ctx.getProjectInTx(tx, userId, projectId) : null;
          const sets = ['updated_at = NOW()'];
          const vals = [];
          const addSet = (col, val) => { vals.push(val); sets.push(`${col} = $${vals.length}`); };
          if (patch.name !== undefined) {
            const name = __ctx.cleanName(patch.name);
            if (cur.status === 'active' && await __ctx.findActiveByName(tx, cur.user_id, name, projectId)) throw __ctx.nameTakenError();
            addSet('name', name);
          }
          if (patch.color !== undefined) addSet('color', __ctx.cleanColor(patch.color));
          if (patch.icon !== undefined) addSet('icon', String(patch.icon || '').trim());
          if (patch.description !== undefined) addSet('description', __ctx.cleanDescription(patch.description));
          if (patch.sortOrder !== undefined) {
            const v = Number(patch.sortOrder);
            addSet('sort_order', Number.isFinite(v) ? Math.trunc(v) : 0);
          }
          if (sets.length > 1) {
            vals.push(projectId);
            await tx.query(`UPDATE projects SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
          }
          if (patch.description !== undefined) {
            await __ctx.links?.syncSource(tx, {
              sourceType: 'project', sourceId: projectId, userId,
              content: __ctx.cleanDescription(patch.description), previousContent: cur.description || '',
            });
          }
          const updated = await __ctx.getProjectInTx(tx, userId, projectId);
          if (__ctx.journal) {
            await __ctx.journal.recordProjectHistoryTx(tx, {
              userId, projectId, actor, action: 'update',
              oldSnap: __ctx.journal.projectSnapshot(oldProject), newSnap: __ctx.journal.projectSnapshot(updated),
            });
          }
          return updated;
        });
      } catch (err) {
        if (__ctx.isUniqueViolation(err)) throw __ctx.nameTakenError();
        throw err;
      }
    }
  
  
  
    async function completeProject(userId, projectId, actor = 'system') {
      return __ctx.db.transaction(async (tx) => {
        await lockMembershipUsers(tx, [userId]);
        await requireActiveActor(tx, userId);
        await __ctx.access.lockProjectTx(tx, projectId);
        await __ctx.assertCanManageProjectTx(tx, userId, projectId, 'Nur Owner dürfen Projekte abschließen');
        const r = await tx.query('SELECT * FROM projects WHERE id = $1', [projectId]);
        const cur = r.rows[0];
        if (!cur) return null;
        if (cur.status !== 'active') return { invalidState: true, status: cur.status };
        const cR = await tx.query(
          `SELECT COUNT(*)::int AS n FROM tasks
           WHERE project_id = $1 AND NOT done AND list <> 'done'`,
          [projectId]
        );
        const openCount = Number(cR.rows[0].n) || 0;
        if (openCount > 0) return { blocked: true, openCount };
        const oldProject = await __ctx.getProjectInTx(tx, userId, projectId);
        await tx.query(
          `UPDATE projects SET status = 'completed', completed_at = NOW(), archived_at = NULL, updated_at = NOW() WHERE id = $1`,
          [projectId]
        );
        const updated = await __ctx.getProjectInTx(tx, userId, projectId);
        if (__ctx.journal) {
          await __ctx.journal.recordProjectHistoryTx(tx, {
            userId, projectId, actor, action: 'update',
            oldSnap: __ctx.journal.projectSnapshot(oldProject), newSnap: __ctx.journal.projectSnapshot(updated),
          });
        }
        return { project: updated };
      });
    }

  return { findActiveByName, roleInTx, assertCanManageProjectTx, getProjectInTx, assertAssignable, assignableProjectId, listProjects, getProject, createProject, updateProject, completeProject };
}

module.exports = { installProjectRepoFn01 };
