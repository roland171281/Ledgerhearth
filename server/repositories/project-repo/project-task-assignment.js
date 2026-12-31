'use strict';

/**
 * Task-to-project assignment policy and restore fallback.
 */

function installProjectTaskAssignment(__ctx) {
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
  
  
  
  return { assertAssignable, assignableProjectId };
}

module.exports = { installProjectTaskAssignment };
