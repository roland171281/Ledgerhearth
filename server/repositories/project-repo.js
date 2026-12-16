'use strict';

const { ERROR_CODES, HttpError } = require('../errors');
const { HEX_COLOR_RE, uid } = require('../domain');

/**
 * Projects with shared membership.
 *
 * - `projects.user_id` is the creator for compatibility/audit.
 * - `project_members` is the authorization source (multiple owners allowed).
 * - Tasks belong to their creator (`tasks.user_id`) and carry `owner_id` for
 *   explicit ownership transfer. Project membership grants access, not ownership.
 */

const PROJECT_SELECT = `
  SELECT p.id, p.name, p.color, p.icon, p.description, p.status, p.sort_order,
         p.user_id, p.created_at, p.updated_at, p.completed_at, p.archived_at,
         pm.role,
         COUNT(t.id) FILTER (WHERE t.id IS NOT NULL AND NOT t.done AND t.list <> 'done') AS open_count,
         COUNT(t.id) FILTER (WHERE t.id IS NOT NULL AND (t.done OR t.list = 'done')) AS done_count,
         COUNT(t.id) AS total_count
  FROM projects p
  JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
  LEFT JOIN tasks t ON t.project_id = p.id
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
    createdBy: row.user_id || null,
    role: row.role || null,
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
  if (!n) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Projektname darf nicht leer sein');
  return n;
}
function cleanDescription(description) { return String(description || ''); }
function cleanColor(color) {
  const c = String(color || '').trim();
  if (!c) return '';
  if (!HEX_COLOR_RE.test(c)) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Ungültige Projektfarbe');
  return c.toLowerCase();
}
function isUniqueViolation(err) {
  return err && (err.code === '23505' || /duplicate key|unique/i.test(String(err.message || '')));
}
function forbidden(message = 'Keine Berechtigung für dieses Projekt') {
  return new HttpError(403, ERROR_CODES.PROJECT_FORBIDDEN, message);
}
function nameTakenError() {
  return new HttpError(409, ERROR_CODES.PROJECT_NAME_TAKEN, 'Ein aktives Projekt mit diesem Namen existiert bereits');
}

function createProjectRepo(db, { journal = null, access }) {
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
    return access.roleFor(tx, userId, projectId);
  }

  async function getProjectInTx(tx, userId, projectId) {
    const r = await tx.query(
      `${PROJECT_SELECT} WHERE p.id = $2 GROUP BY p.id, pm.role`,
      [userId, projectId]
    );
    const project = mapProjectRow(r.rows[0]);
    if (project) project.members = await access.membersFor(tx, projectId);
    return project;
  }

  async function assertAssignable(q, userId, projectId) {
    if (projectId === undefined || projectId === null || projectId === '') return null;
    const pid = String(projectId);
    const r = await q.query(
      `SELECT p.status, pm.role FROM projects p
       JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
       WHERE p.id = $1 FOR UPDATE`,
      [pid, userId]
    );
    if (!r.rows[0]) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Projekt nicht gefunden');
    if (r.rows[0].role === 'viewer') throw forbidden('Viewer dürfen keine Aufgaben zuordnen');
    if (r.rows[0].status !== 'active') {
      throw new HttpError(409, ERROR_CODES.PROJECT_NOT_ACTIVE, 'Aufgaben können nur aktiven Projekten zugeordnet werden');
    }
    return pid;
  }
  async function assignableProjectId(q, userId, projectId) {
    if (!projectId) return null;
    try { return await assertAssignable(q, userId, projectId); } catch { return null; }
  }

  async function listProjects(userId) {
    const r = await db.query(
      `${PROJECT_SELECT} GROUP BY p.id, pm.role
       ORDER BY p.sort_order ASC, p.created_at ASC, p.id ASC`,
      [userId]
    );
    const rows = r.rows.map(mapProjectRow);
    for (const project of rows) project.members = await access.membersFor(db, project.id);
    return rows;
  }

  async function getProject(userId, projectId) {
    const r = await db.query(
      `${PROJECT_SELECT} WHERE p.id = $2 GROUP BY p.id, pm.role`,
      [userId, projectId]
    );
    const project = mapProjectRow(r.rows[0]);
    if (project) project.members = await access.membersFor(db, projectId);
    return project;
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
        await tx.query(
          `INSERT INTO project_members (project_id, user_id, role, added_by, created_at)
           VALUES ($1, $2, 'owner', $2, $3)`,
          [id, userId, new Date().toISOString()]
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

  async function updateProject(userId, projectId, patch = {}, actor = 'system') {
    try {
      return await db.transaction(async (tx) => {
        const role = await roleInTx(tx, userId, projectId);
        if (role !== 'owner') throw forbidden('Nur Owner dürfen Projektdaten ändern');
        const curR = await tx.query('SELECT * FROM projects WHERE id = $1', [projectId]);
        const cur = curR.rows[0];
        if (!cur) return null;
        const oldProject = journal ? await getProjectInTx(tx, userId, projectId) : null;
        const sets = ['updated_at = NOW()'];
        const vals = [];
        const addSet = (col, val) => { vals.push(val); sets.push(`${col} = $${vals.length}`); };
        if (patch.name !== undefined) {
          const name = cleanName(patch.name);
          if (cur.status === 'active' && await findActiveByName(tx, cur.user_id, name, projectId)) throw nameTakenError();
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
          vals.push(projectId);
          await tx.query(`UPDATE projects SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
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

  async function completeProject(userId, projectId, actor = 'system') {
    return db.transaction(async (tx) => {
      const role = await roleInTx(tx, userId, projectId);
      if (role !== 'owner') throw forbidden('Nur Owner dürfen Projekte abschließen');
      const r = await tx.query('SELECT * FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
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
      const oldProject = await getProjectInTx(tx, userId, projectId);
      await tx.query(
        `UPDATE projects SET status = 'completed', completed_at = NOW(), archived_at = NULL, updated_at = NOW() WHERE id = $1`,
        [projectId]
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

  async function reopenProject(userId, projectId, actor = 'system') {
    try {
      return await db.transaction(async (tx) => {
        const role = await roleInTx(tx, userId, projectId);
        if (role !== 'owner') throw forbidden('Nur Owner dürfen Projekte wieder öffnen');
        const curR = await tx.query('SELECT * FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
        const cur = curR.rows[0];
        if (!cur) return null;
        if (cur.status === 'active') return getProjectInTx(tx, userId, projectId);
        if (await findActiveByName(tx, cur.user_id, cur.name, projectId)) throw nameTakenError();
        const oldProject = await getProjectInTx(tx, userId, projectId);
        await tx.query(
          `UPDATE projects SET status = 'active', completed_at = NULL, archived_at = NULL, updated_at = NOW() WHERE id = $1`,
          [projectId]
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

  async function archiveProject(userId, projectId, actor = 'system') {
    return db.transaction(async (tx) => {
      const role = await roleInTx(tx, userId, projectId);
      if (role !== 'owner') throw forbidden('Nur Owner dürfen Projekte archivieren');
      const oldProject = await getProjectInTx(tx, userId, projectId);
      if (!oldProject) return null;
      const r = await tx.query(
        `UPDATE projects SET status = 'archived', archived_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND status IN ('active', 'completed')`,
        [projectId]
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

  async function deleteProject(userId, projectId, actor = 'system') {
    return db.transaction(async (tx) => {
      const role = await roleInTx(tx, userId, projectId);
      if (role !== 'owner') throw forbidden('Nur Owner dürfen Projekte löschen');
      const before = await getProjectInTx(tx, userId, projectId);
      if (!before) return null;
      if (journal) {
        await journal.recordProjectHistoryTx(tx, {
          userId, projectId, actor, action: 'delete', oldSnap: journal.projectSnapshot(before),
        });
      }
      await tx.query('DELETE FROM projects WHERE id = $1', [projectId]);
      return { openCount: before.openCount, totalCount: before.totalCount };
    });
  }

  async function listMembers(userId, projectId) {
    if (!(await roleInTx(db, userId, projectId))) return null;
    return access.membersFor(db, projectId);
  }

  async function addMember(userId, projectId, input = {}) {
    const ownerRole = await roleInTx(db, userId, projectId);
    if (ownerRole !== 'owner') throw forbidden('Nur Owner dürfen Mitglieder verwalten');
    const username = String(input.username || '').trim();
    const role = String(input.role || 'editor');
    if (!['owner', 'editor', 'viewer'].includes(role)) {
      throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Ungültige Projektrolle');
    }
    const userR = await db.query(
      'SELECT id, username, display_name, is_active FROM users WHERE LOWER(username) = LOWER($1)',
      [username]
    );
    const user = userR.rows[0];
    if (!user || !user.is_active) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
    try {
      await db.query(
        `INSERT INTO project_members (project_id, user_id, role, added_by, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [projectId, user.id, role, userId, new Date().toISOString()]
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, ERROR_CODES.PROJECT_MEMBER_EXISTS, 'Benutzer ist bereits Mitglied');
      throw err;
    }
    return { id: user.id, role, username: user.username, displayName: user.display_name || user.username };
  }

  async function updateMember(userId, projectId, memberId, input = {}) {
    const ownerRole = await roleInTx(db, userId, projectId);
    if (ownerRole !== 'owner') throw forbidden('Nur Owner dürfen Rollen ändern');
    const role = String(input.role || '');
    if (!['owner', 'editor', 'viewer'].includes(role)) {
      throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Ungültige Projektrolle');
    }
    const curR = await db.query(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
      [projectId, memberId]
    );
    const cur = curR.rows[0];
    if (!cur) return null;
    if (cur.role === 'owner' && role !== 'owner') {
      const c = await db.query("SELECT COUNT(*)::int AS n FROM project_members WHERE project_id = $1 AND role = 'owner'", [projectId]);
      if (Number(c.rows[0].n) <= 1) throw new HttpError(409, ERROR_CODES.PROJECT_LAST_OWNER, 'Mindestens ein Owner muss bleiben');
    }
    await db.query(
      'UPDATE project_members SET role = $1 WHERE project_id = $2 AND user_id = $3',
      [role, projectId, memberId]
    );
    const userR = await db.query('SELECT username, display_name FROM users WHERE id = $1', [memberId]);
    const u = userR.rows[0] || {};
    return { id: memberId, role, username: u.username || '', displayName: u.display_name || u.username || '' };
  }

  async function removeMember(userId, projectId, memberId) {
    const ownerRole = await roleInTx(db, userId, projectId);
    if (ownerRole !== 'owner') throw forbidden('Nur Owner dürfen Mitglieder entfernen');
    const curR = await db.query(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
      [projectId, memberId]
    );
    const cur = curR.rows[0];
    if (!cur) return false;
    if (cur.role === 'owner') {
      const c = await db.query("SELECT COUNT(*)::int AS n FROM project_members WHERE project_id = $1 AND role = 'owner'", [projectId]);
      if (Number(c.rows[0].n) <= 1) throw new HttpError(409, ERROR_CODES.PROJECT_LAST_OWNER, 'Mindestens ein Owner muss bleiben');
    }
    const t = await db.query(
      'SELECT COUNT(*)::int AS n FROM tasks WHERE project_id = $1 AND (owner_id = $2 OR (owner_id IS NULL AND user_id = $2))',
      [projectId, memberId]
    );
    if (Number(t.rows[0].n) > 0) {
      throw new HttpError(409, ERROR_CODES.PROJECT_MEMBER_HAS_TASKS, 'Mitglied besitzt noch Aufgaben in diesem Projekt');
    }
    const r = await db.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [projectId, memberId]);
    return r.rowCount > 0;
  }

  async function listShareCandidates(userId, projectId) {
    if ((await roleInTx(db, userId, projectId)) !== 'owner') throw forbidden('Nur Owner dürfen Benutzer suchen');
    const r = await db.query(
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

  return {
    assertAssignable, assignableProjectId, listProjects, getProject, getProjectInTx,
    createProject, updateProject, completeProject, reopenProject, archiveProject, deleteProject,
    listMembers, listShareCandidates, addMember, updateMember, removeMember, roleInTx,
  };
}

module.exports = { createProjectRepo, mapProjectRow, PROJECT_SELECT };
