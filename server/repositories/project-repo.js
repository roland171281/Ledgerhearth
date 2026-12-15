'use strict';

const { ERROR_CODES, HttpError } = require('../errors');
const { HEX_COLOR_RE, uid } = require('../domain');

/**
 * Projects: flat parent grouping above tasks.
 *
 * Invariants (see tickets/2026-12-14-projects.md):
 * - exactly one nullable project per task (tasks.project_id)
 * - tasks may only be assigned to ACTIVE projects owned by the user
 * - a project can only be completed with zero open tasks (done = FALSE and
 *   list <> 'done'); the check and the status update run in one transaction
 *   with a row lock on the project
 * - progress (open/done counts) is always derived, never stored
 */

const PROJECT_SELECT = `
  SELECT p.id, p.name, p.color, p.icon, p.description, p.status, p.sort_order,
         p.created_at, p.updated_at, p.completed_at, p.archived_at,
         COUNT(t.id) FILTER (WHERE t.id IS NOT NULL AND NOT t.done AND t.list <> 'done') AS open_count,
         COUNT(t.id) FILTER (WHERE t.id IS NOT NULL AND (t.done OR t.list = 'done')) AS done_count,
         COUNT(t.id) AS total_count
  FROM projects p
  LEFT JOIN tasks t ON t.project_id = p.id AND t.user_id = p.user_id
`;

function mapProjectRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name || '',
    color: row.color || '',
    icon: row.icon || '',
    description: row.description || '',
    status: row.status || 'active',
    sortOrder: Number(row.sort_order) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at || null,
    archivedAt: row.archived_at || null,
    openCount: Number(row.open_count) || 0,
    doneCount: Number(row.done_count) || 0,
    totalCount: Number(row.total_count) || 0,
  };
}

function cleanName(name) {
  const n = String(name || '').trim();
  if (!n) {
    throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Projektname darf nicht leer sein');
  }
  return n;
}

function cleanDescription(description) {
  // Rich text (HTML with image references), stored as entered — same as task notes.
  return String(description || '');
}

function cleanColor(color) {
  const c = String(color || '').trim();
  if (!c) return '';
  if (!HEX_COLOR_RE.test(c)) {
    throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Ungültige Projektfarbe');
  }
  return c.toLowerCase();
}

function isUniqueViolation(err) {
  return err && (err.code === '23505' || /duplicate key|unique/i.test(String(err.message || '')));
}

function createProjectRepo(db, { journal = null } = {}) {
  /** Active project with the same (case-insensitive) name owned by the user? */
  async function findActiveByName(q, userId, name, excludeId = null) {
    const r = await q.query(
      `SELECT id FROM projects
       WHERE user_id = $1 AND status = 'active' AND LOWER(name) = LOWER($2)
         AND ($3::text IS NULL OR id <> $3)`,
      [userId, name, excludeId]
    );
    return r.rows[0] || null;
  }

  function nameTakenError() {
    return new HttpError(409, ERROR_CODES.PROJECT_NAME_TAKEN, 'Ein aktives Projekt mit diesem Namen existiert bereits');
  }

  /**
   * Validates that tasks may be assigned to this project: it must exist,
   * belong to the user and be active. Returns the project id (or null).
   * Runs inside the caller's transaction (`q`) and locks the project row
   * (FOR UPDATE) so a parallel complete() cannot slip between the check
   * and the task write.
   */
  async function assertAssignable(q, userId, projectId) {
    if (projectId === undefined || projectId === null || projectId === '') return null;
    const pid = String(projectId);
    const r = await q.query(
      'SELECT status FROM projects WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [pid, userId]
    );
    if (!r.rows[0]) {
      throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
    }
    if (r.rows[0].status !== 'active') {
      throw new HttpError(409, ERROR_CODES.PROJECT_NOT_ACTIVE, 'Aufgaben können nur aktiven Projekten zugeordnet werden');
    }
    return pid;
  }

  /** Non-throwing variant for revision restore: returns id or null. */
  async function assignableProjectId(q, userId, projectId) {
    if (!projectId) return null;
    try {
      return await assertAssignable(q, userId, projectId);
    } catch {
      return null;
    }
  }

  async function listProjects(userId) {
    const r = await db.query(
      `${PROJECT_SELECT}
       WHERE p.user_id = $1
       GROUP BY p.id
       ORDER BY p.sort_order ASC, p.created_at ASC, p.id ASC`,
      [userId]
    );
    return r.rows.map(mapProjectRow);
  }

  async function getProject(userId, projectId) {
    const r = await db.query(
      `${PROJECT_SELECT}
       WHERE p.id = $1 AND p.user_id = $2
       GROUP BY p.id`,
      [projectId, userId]
    );
    return mapProjectRow(r.rows[0]);
  }

  async function createProject(userId, input = {}, actor = 'system') {
    const name = cleanName(input.name);
    const color = cleanColor(input.color);
    const icon = String(input.icon || '').trim();
    const description = cleanDescription(input.description);
    const sortOrder = Number.isFinite(Number(input.sortOrder)) ? Math.trunc(Number(input.sortOrder)) : 0;
    const id = uid('p');

    try {
      return await db.transaction(async (tx) => {
        if (await findActiveByName(tx, userId, name)) throw nameTakenError();
        await tx.query(
          `INSERT INTO projects (id, user_id, name, color, icon, description, status, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, 'active', $7)`,
          [id, userId, name, color, icon, description, sortOrder]
        );
        const created = await getProjectInTx(tx, userId, id);
        if (journal) {
          await journal.recordProjectHistoryTx(tx, {
            userId, projectId: id, actor, action: 'create', newSnap: journal.projectSnapshot(created),
          });
        }
        return created;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTakenError();
      throw err;
    }
  }

  async function getProjectInTx(tx, userId, projectId) {
    const r = await tx.query(
      `${PROJECT_SELECT}
       WHERE p.id = $1 AND p.user_id = $2
       GROUP BY p.id`,
      [projectId, userId]
    );
    return mapProjectRow(r.rows[0]);
  }

  async function updateProject(userId, projectId, patch = {}, actor = 'system') {
    try {
      return await db.transaction(async (tx) => {
        const curR = await tx.query(
          'SELECT * FROM projects WHERE id = $1 AND user_id = $2',
          [projectId, userId]
        );
        const cur = curR.rows[0];
        if (!cur) return null;
        const oldProject = journal ? await getProjectInTx(tx, userId, projectId) : null;

        const sets = ['updated_at = NOW()'];
        const vals = [];
        const addSet = (col, val) => {
          vals.push(val);
          sets.push(`${col} = $${vals.length}`);
        };

        if (patch.name !== undefined) {
          const name = cleanName(patch.name);
          if (cur.status === 'active' && await findActiveByName(tx, userId, name, projectId)) {
            throw nameTakenError();
          }
          addSet('name', name);
        }
        if (patch.color !== undefined) addSet('color', cleanColor(patch.color));
        if (patch.icon !== undefined) addSet('icon', String(patch.icon || '').trim());
        if (patch.description !== undefined) addSet('description', cleanDescription(patch.description));
        if (patch.sortOrder !== undefined) {
          const v = Number(patch.sortOrder);
          addSet('sort_order', Number.isFinite(v) ? Math.trunc(v) : 0);
        }

        if (sets.length > 1) {
          vals.push(projectId, userId);
          await tx.query(
            `UPDATE projects SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND user_id = $${vals.length}`,
            vals
          );
        }
        const updated = await getProjectInTx(tx, userId, projectId);
        if (journal) {
          await journal.recordProjectHistoryTx(tx, {
            userId, projectId, actor, action: 'update',
            oldSnap: journal.projectSnapshot(oldProject), newSnap: journal.projectSnapshot(updated),
          });
        }
        return updated;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTakenError();
      throw err;
    }
  }

  /**
   * Completes a project only with zero open tasks. The open-count check and
   * the status update run in one transaction holding a row lock on the
   * project, so a parallel create/update cannot slip a task in between.
   * Returns { project } | { blocked: true, openCount } | { invalidState: true, status } | null.
   */
  async function completeProject(userId, projectId, actor = 'system') {
    return db.transaction(async (tx) => {
      const r = await tx.query(
        'SELECT * FROM projects WHERE id = $1 AND user_id = $2 FOR UPDATE',
        [projectId, userId]
      );
      const cur = r.rows[0];
      if (!cur) return null;
      if (cur.status !== 'active') return { invalidState: true, status: cur.status };

      const cR = await tx.query(
        `SELECT COUNT(*)::int AS n FROM tasks
         WHERE project_id = $1 AND user_id = $2 AND NOT done AND list <> 'done'`,
        [projectId, userId]
      );
      const openCount = Number(cR.rows[0].n) || 0;
      if (openCount > 0) return { blocked: true, openCount };

      const oldProject = await getProjectInTx(tx, userId, projectId);
      await tx.query(
        `UPDATE projects SET status = 'completed', completed_at = NOW(), archived_at = NULL, updated_at = NOW()
         WHERE id = $1 AND user_id = $2`,
        [projectId, userId]
      );
      const updated = await getProjectInTx(tx, userId, projectId);
      if (journal) {
        await journal.recordProjectHistoryTx(tx, {
          userId, projectId, actor, action: 'update',
          oldSnap: journal.projectSnapshot(oldProject), newSnap: journal.projectSnapshot(updated),
        });
      }
      return { project: updated };
    });
  }

  /** completed/archived -> active. Returns the project or null. */
  async function reopenProject(userId, projectId, actor = 'system') {
    try {
      return await db.transaction(async (tx) => {
        const curR = await tx.query(
          'SELECT * FROM projects WHERE id = $1 AND user_id = $2 FOR UPDATE',
          [projectId, userId]
        );
        const cur = curR.rows[0];
        if (!cur) return null;
        if (cur.status === 'active') return getProjectInTx(tx, userId, projectId); // idempotent
        // Reopening must not create two active projects with the same name.
        if (await findActiveByName(tx, userId, cur.name, projectId)) throw nameTakenError();
        const oldProject = await getProjectInTx(tx, userId, projectId);
        await tx.query(
          `UPDATE projects SET status = 'active', completed_at = NULL, archived_at = NULL, updated_at = NOW()
           WHERE id = $1 AND user_id = $2`,
          [projectId, userId]
        );
        const updated = await getProjectInTx(tx, userId, projectId);
        if (journal) {
          await journal.recordProjectHistoryTx(tx, {
            userId, projectId, actor, action: 'update',
            oldSnap: journal.projectSnapshot(oldProject), newSnap: journal.projectSnapshot(updated),
          });
        }
        return updated;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTakenError();
      throw err;
    }
  }

  /** active/completed -> archived (anytime). Returns the project or null. */
  async function archiveProject(userId, projectId, actor = 'system') {
    return db.transaction(async (tx) => {
      const oldProject = await getProjectInTx(tx, userId, projectId);
      if (!oldProject) return null;
      const r = await tx.query(
        `UPDATE projects SET status = 'archived', archived_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND user_id = $2 AND status IN ('active', 'completed')`,
        [projectId, userId]
      );
      if (r.rowCount === 0) return oldProject;
      const updated = await getProjectInTx(tx, userId, projectId);
      if (journal) {
        await journal.recordProjectHistoryTx(tx, {
          userId, projectId, actor, action: 'update',
          oldSnap: journal.projectSnapshot(oldProject), newSnap: journal.projectSnapshot(updated),
        });
      }
      return updated;
    });
  }

  /**
   * Deletes the project; tasks are detached via FK ON DELETE SET NULL.
   * Returns { openCount, totalCount } of detached tasks, or null if not found.
   */
  async function deleteProject(userId, projectId, actor = 'system') {
    return db.transaction(async (tx) => {
      const before = await getProjectInTx(tx, userId, projectId);
      if (!before) return null;
      if (journal) {
        await journal.recordProjectHistoryTx(tx, {
          userId, projectId, actor, action: 'delete', oldSnap: journal.projectSnapshot(before),
        });
      }
      await tx.query('DELETE FROM projects WHERE id = $1 AND user_id = $2', [projectId, userId]);
      return { openCount: before.openCount, totalCount: before.totalCount };
    });
  }

  return {
    assertAssignable,
    assignableProjectId,
    listProjects,
    getProject,
    createProject,
    updateProject,
    completeProject,
    reopenProject,
    archiveProject,
    deleteProject,
  };
}

module.exports = { createProjectRepo, mapProjectRow, PROJECT_SELECT };
