'use strict';

/**
 * Factory module createProjectRepo: functions (project-lifecycle).
 */

const { lockMembershipUsers, requireActiveActor } = require('../membership-lock');

function installProjectLifecycle(__ctx) {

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



  return { reopenProject, archiveProject, deleteProject };

}

module.exports = { installProjectLifecycle };
