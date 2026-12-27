'use strict';

/** Audited operator-only repair for projects without an active owner. */
const { uid } = require('../server/domain');
const { lockMembershipUsers } = require('../server/repositories/membership-lock');

/**
 * Creates a project-owner remediation service for a direct database operator.
 * @param {{db: object, lockUsers?: Function, makeId?: Function}} dependencies Query/transaction adapter and optional test seams.
 * @returns {{listProjectsWithoutActiveOwner: Function, assignProjectOwner: Function}} Read and repair operations.
 * @throws {TypeError} When the database adapter is missing or incomplete.
 */
function createProjectOwnerRemediation({ db, lockUsers = lockMembershipUsers, makeId = uid } = {}) {
  if (!db || typeof db.query !== 'function' || typeof db.transaction !== 'function') {
    throw new TypeError('Ein PostgreSQL-Adapter mit Query- und Transaktionszugriff ist erforderlich');
  }

  /**
   * Lists projects that currently have no active, non-deleted owner.
   * @returns {Promise<Array<{id: string, name: string, status: string}>>} Projects requiring operator review.
   * @throws {Error} When the database query fails.
   */
  async function listProjectsWithoutActiveOwner() {
    const result = await db.query(
      `SELECT p.id, p.name, p.status
       FROM projects p
       WHERE NOT EXISTS (
         SELECT 1 FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id = p.id AND pm.role = 'owner'
           AND u.is_active = TRUE AND u.deleted_at IS NULL
       )
       ORDER BY p.id`
    );
    return result.rows.map((row) => ({ id: row.id, name: row.name, status: row.status }));
  }

  /**
   * Assigns an explicitly selected active user as project owner and records an audit event atomically.
   * @param {{projectId: string, userId: string, operator: string, changeReference: string}} input Operator selection and audit identity.
   * @returns {Promise<{projectId: string, userId: string, previousRole: string|null, auditId: string}>} Applied repair.
   * @throws {Error} When input is invalid, the project/user is unavailable, an active owner already exists, or persistence fails.
   */
  async function assignProjectOwner({ projectId, userId, operator, changeReference } = {}) {
    const input = normalizeAssignment({ projectId, userId, operator, changeReference });
    return db.transaction(async (tx) => {
      await lockUsers(tx, [input.userId]);
      const projectResult = await tx.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [input.projectId]);
      if (!projectResult.rows[0]) throw remediationError('PROJECT_NOT_FOUND', 'Projekt nicht gefunden');
      const userResult = await tx.query(
        'SELECT id FROM users WHERE id = $1 AND is_active = TRUE AND deleted_at IS NULL FOR UPDATE',
        [input.userId]
      );
      if (!userResult.rows[0]) throw remediationError('ACTIVE_USER_REQUIRED', 'Ausgewählter Benutzer ist nicht aktiv');
      const ownerResult = await tx.query(
        `SELECT 1 FROM project_members pm JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id = $1 AND pm.role = 'owner' AND u.is_active = TRUE AND u.deleted_at IS NULL LIMIT 1`,
        [input.projectId]
      );
      if (ownerResult.rows[0]) throw remediationError('ACTIVE_OWNER_ALREADY_EXISTS', 'Projekt hat bereits einen aktiven Owner');
      const membershipResult = await tx.query(
        'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2 FOR UPDATE',
        [input.projectId, input.userId]
      );
      const previousRole = membershipResult.rows[0]?.role || null;
      await tx.query(
        `INSERT INTO project_members (project_id, user_id, role, added_by, created_at)
         VALUES ($1, $2, 'owner', NULL, $3)
         ON CONFLICT (project_id, user_id) DO UPDATE SET role = 'owner'`,
        [input.projectId, input.userId, new Date().toISOString()]
      );
      const auditId = makeId('a');
      await tx.query(
        `INSERT INTO audit_log (id, actor_user_id, target_user_id, action, details, created_at)
         VALUES ($1, NULL, $2, 'project.owner.remediation', $3, NOW())`,
        [auditId, input.userId, JSON.stringify({
          projectId: input.projectId,
          previousRole,
          operator: input.operator,
          changeReference: input.changeReference,
        })]
      );
      return { projectId: input.projectId, userId: input.userId, previousRole, auditId };
    });
  }

  return { listProjectsWithoutActiveOwner, assignProjectOwner };
}

function normalizeAssignment({ projectId, userId, operator, changeReference } = {}) {
  const values = { projectId, userId, operator, changeReference };
  for (const [key, value] of Object.entries(values)) {
    if (typeof value !== 'string' || !value.trim() || value.length > 200 || /[\u0000-\u001f\u007f]/.test(value)) {
      throw remediationError('INVALID_INPUT', `${key} muss 1 bis 200 Zeichen ohne Steuerzeichen enthalten`);
    }
    values[key] = value.trim();
  }
  return values;
}

function remediationError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

module.exports = { createProjectOwnerRemediation };
