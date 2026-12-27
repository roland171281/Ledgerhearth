'use strict';

/**
 * Factory module createProjectRepo: functions (project-repo-fn-02).
 */

const { lockMembershipUsers, requireActiveActor } = require('../membership-lock');

function installProjectRepoFn02(__ctx) {
  
    async function reopenProject(userId, projectId, actor = 'system') {
      try {
        return await __ctx.db.transaction(async (tx) => {
          await lockMembershipUsers(tx, [userId]);
          await requireActiveActor(tx, userId);
          await __ctx.access.lockProjectTx(tx, projectId);
          await __ctx.assertCanManageProjectTx(tx, userId, projectId, 'Nur Owner dürfen Projekte wieder öffnen');
          const curR = await tx.query('SELECT * FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
          const cur = curR.rows[0];
          if (!cur) return null;
          if (cur.status === 'active') return __ctx.getProjectInTx(tx, userId, projectId);
          if (await __ctx.findActiveByName(tx, cur.user_id, cur.name, projectId)) throw __ctx.nameTakenError();
          const oldProject = await __ctx.getProjectInTx(tx, userId, projectId);
          await tx.query(
            `UPDATE projects SET status = 'active', completed_at = NULL, archived_at = NULL, updated_at = NOW() WHERE id = $1`,
            [projectId]
          );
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
  
  
  
    async function archiveProject(userId, projectId, actor = 'system') {
      return __ctx.db.transaction(async (tx) => {
        await lockMembershipUsers(tx, [userId]);
        await requireActiveActor(tx, userId);
        await __ctx.access.lockProjectTx(tx, projectId);
        await __ctx.assertCanManageProjectTx(tx, userId, projectId, 'Nur Owner dürfen Projekte archivieren');
        const oldProject = await __ctx.getProjectInTx(tx, userId, projectId);
        if (!oldProject) return null;
        const r = await tx.query(
          `UPDATE projects SET status = 'archived', archived_at = NOW(), updated_at = NOW()
           WHERE id = $1 AND status IN ('active', 'completed')`,
          [projectId]
        );
        if (r.rowCount === 0) return oldProject;
        const updated = await __ctx.getProjectInTx(tx, userId, projectId);
        if (__ctx.journal) {
          await __ctx.journal.recordProjectHistoryTx(tx, {
            userId, projectId, actor, action: 'update',
            oldSnap: __ctx.journal.projectSnapshot(oldProject), newSnap: __ctx.journal.projectSnapshot(updated),
          });
        }
        return updated;
      });
    }
  
  
  
    async function deleteProject(userId, projectId, actor = 'system') {
      return __ctx.db.transaction(async (tx) => {
        await lockMembershipUsers(tx, [userId]);
        await requireActiveActor(tx, userId);
        await __ctx.access.lockProjectTx(tx, projectId);
        await __ctx.assertCanManageProjectTx(tx, userId, projectId, 'Nur Owner dürfen Projekte löschen');
        const before = await __ctx.getProjectInTx(tx, userId, projectId);
        if (!before) return null;
        if (__ctx.journal) {
          await __ctx.journal.recordProjectHistoryTx(tx, {
            userId, projectId, actor, action: 'delete', oldSnap: __ctx.journal.projectSnapshot(before),
          });
        }
        await __ctx.links?.cleanupProject(tx, projectId);
        await tx.query('DELETE FROM projects WHERE id = $1', [projectId]);
        return { openCount: before.openCount, totalCount: before.totalCount };
      });
    }
  
  
  
    async function listMembers(userId, projectId) {
      if (!(await __ctx.roleInTx(__ctx.db, userId, projectId))) return null;
      return __ctx.access.membersFor(__ctx.db, projectId);
    }
  
  
  
    async function addMember(userId, projectId, input = {}) {
      return __ctx.db.transaction(async (tx) => {
        const ownerRole = await __ctx.roleInTx(tx, userId, projectId);
        if (ownerRole !== 'owner') throw __ctx.forbidden('Nur Owner dürfen Mitglieder verwalten');
        const username = String(input.username || '').trim();
        const role = String(input.role || 'editor');
        if (!['owner', 'editor', 'viewer'].includes(role)) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Ungültige Projektrolle');
        }
        const userR = await tx.query(
          'SELECT id, username, display_name FROM users WHERE LOWER(username) = LOWER($1)',
          [username]
        );
        if (!userR.rows[0]) throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
        const userIdToAdd = userR.rows[0].id;
        await lockMembershipUsers(tx, [userId, userIdToAdd]);
        await requireActiveActor(tx, userId);
        await tx.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
        const currentOwnerRole = await __ctx.roleInTx(tx, userId, projectId);
        if (currentOwnerRole !== 'owner') throw __ctx.forbidden('Nur Owner dürfen Mitglieder verwalten');
        const currentUser = await tx.query(
          'SELECT id, username, display_name, is_active, deleted_at FROM users WHERE id = $1 FOR UPDATE', [userIdToAdd]
        );
        const user = currentUser.rows[0];
        if (!user || !user.is_active || user.deleted_at) throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
        try {
          await tx.query(
            `INSERT INTO project_members (project_id, user_id, role, added_by, created_at)
             VALUES ($1, $2, $3, $4, $5)`,
            [projectId, user.id, role, userId, new Date().toISOString()]
          );
        } catch (err) {
          if (__ctx.isUniqueViolation(err)) throw new __ctx.HttpError(409, __ctx.ERROR_CODES.PROJECT_MEMBER_EXISTS, 'Benutzer ist bereits Mitglied');
          throw err;
        }
        return { id: user.id, role, username: user.username, displayName: user.display_name || user.username };
      });
    }
  
  
  
    async function updateMember(userId, projectId, memberId, input = {}) {
      return __ctx.db.transaction(async (tx) => {
        await lockMembershipUsers(tx, [userId, memberId]);
        await requireActiveActor(tx, userId);
        await tx.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
        const ownerRole = await __ctx.roleInTx(tx, userId, projectId);
        if (ownerRole !== 'owner') throw __ctx.forbidden('Nur Owner dürfen Rollen ändern');
        const role = String(input.role || '');
        if (!['owner', 'editor', 'viewer'].includes(role)) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Ungültige Projektrolle');
        }
        const curR = await tx.query(
          'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
          [projectId, memberId]
        );
        const cur = curR.rows[0];
        if (!cur) return null;
        const target = await tx.query('SELECT id, is_active, deleted_at FROM users WHERE id = $1 FOR UPDATE', [memberId]);
        if (role === 'owner' && (!target.rows[0]?.is_active || target.rows[0]?.deleted_at)) {
          throw new __ctx.HttpError(409, __ctx.ERROR_CODES.USER_INACTIVE, 'Inaktive Benutzer können nicht Projekt-Owner werden');
        }
        if (cur.role === 'owner' && role !== 'owner') {
          const c = await tx.query(
            `SELECT COUNT(*)::int AS n FROM project_members pm JOIN users u ON u.id = pm.user_id
             WHERE pm.project_id = $1 AND pm.role = 'owner' AND pm.user_id <> $2
               AND u.is_active = TRUE AND u.deleted_at IS NULL`, [projectId, memberId]
          );
          if (Number(c.rows[0].n) === 0) throw new __ctx.HttpError(409, __ctx.ERROR_CODES.PROJECT_LAST_OWNER, 'Mindestens ein aktiver Owner muss bleiben');
        }
        await tx.query(
          'UPDATE project_members SET role = $1 WHERE project_id = $2 AND user_id = $3',
          [role, projectId, memberId]
        );
        const userR = await tx.query('SELECT username, display_name FROM users WHERE id = $1', [memberId]);
        const u = userR.rows[0] || {};
        return { id: memberId, role, username: u.username || '', displayName: u.display_name || u.username || '' };
      });
    }

    async function removeMember(userId, projectId, memberId) {
      return __ctx.db.transaction(async (tx) => {
        await lockMembershipUsers(tx, [userId, memberId]);
        await requireActiveActor(tx, userId);
        await tx.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
        const ownerRole = await __ctx.roleInTx(tx, userId, projectId);
        if (ownerRole !== 'owner') throw __ctx.forbidden('Nur Owner dürfen Mitglieder entfernen');
        const curR = await tx.query(
          'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
          [projectId, memberId]
        );
        const cur = curR.rows[0];
        if (!cur) return false;
        if (cur.role === 'owner') {
          const c = await tx.query(
            `SELECT COUNT(*)::int AS n FROM project_members pm JOIN users u ON u.id = pm.user_id
             WHERE pm.project_id = $1 AND pm.role = 'owner' AND pm.user_id <> $2
               AND u.is_active = TRUE AND u.deleted_at IS NULL`, [projectId, memberId]
          );
          if (Number(c.rows[0].n) === 0) throw new __ctx.HttpError(409, __ctx.ERROR_CODES.PROJECT_LAST_OWNER, 'Mindestens ein aktiver Owner muss bleiben');
        }
        const t = await tx.query(
          'SELECT COUNT(*)::int AS n FROM tasks WHERE project_id = $1 AND (owner_id = $2 OR (owner_id IS NULL AND user_id = $2))',
          [projectId, memberId]
        );
        if (Number(t.rows[0].n) > 0) {
          throw new __ctx.HttpError(409, __ctx.ERROR_CODES.PROJECT_MEMBER_HAS_TASKS, 'Mitglied besitzt noch Aufgaben in diesem Projekt');
        }
        const r = await tx.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [projectId, memberId]);
        return r.rowCount > 0;
      });
    }

    async function listShareCandidates(userId, projectId) {
      if ((await __ctx.roleInTx(__ctx.db, userId, projectId)) !== 'owner') throw __ctx.forbidden('Nur Owner dürfen Benutzer suchen');
      const r = await __ctx.db.query(
        `SELECT u.id, u.username, u.display_name
         FROM users u
         WHERE u.is_active = TRUE
           AND NOT EXISTS (
             SELECT 1 FROM project_members pm
             WHERE pm.project_id = $1 AND pm.user_id = u.id
           )
         ORDER BY COALESCE(u.display_name, u.username)`,
        [projectId]
      );
      return r.rows.map((row) => ({ id: row.id, username: row.username, displayName: row.display_name || row.username }));
    }

  return { reopenProject, archiveProject, deleteProject, listMembers, addMember, updateMember, removeMember, listShareCandidates };
}

module.exports = { installProjectRepoFn02 };
