'use strict';

const { installProjectRecords } = require('./project-repo/project-records.js');
const { installProjectTaskAssignment } = require('./project-repo/project-task-assignment.js');
const { installProjectLifecycle } = require('./project-repo/project-lifecycle.js');
const { installProjectMembership } = require('./project-repo/project-membership.js');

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

/**
 * Creates project repository methods backed by the shared project policy.
 * @param {object} db Query and transaction capable database handle.
 * @param {{journal?: object|null, access: object, links?: object|null}} dependencies Repository collaborators.
 * @returns {object} Project, lifecycle, and membership repository methods.
 * @throws {TypeError} When required shared authorization policy methods are missing.
 */
function createProjectRepo(db, { journal = null, access, links = null } = {}) {
  if (typeof access?.authorize !== 'function' || typeof access?.projectCapabilities !== 'function' ||
      typeof access?.roleFor !== 'function' || typeof access?.membersFor !== 'function' ||
      typeof access?.lockProjectTx !== 'function') {
    throw new TypeError('Project repository requires the complete shared authorization policy.');
  }
  const __ctx = {
    db,
    journal,
    access,
    links,
    PROJECT_SELECT,
    mapProjectRow,
    HttpError,
    ERROR_CODES,
    forbidden,
    cleanName,
    cleanColor,
    cleanDescription,
    uid,
    nameTakenError,
    isUniqueViolation,
  };
  for (const install of [installProjectRecords, installProjectTaskAssignment, installProjectLifecycle, installProjectMembership]) {
    Object.assign(__ctx, install(__ctx));
  }



  return {
    assertAssignable: __ctx.assertAssignable, assignableProjectId: __ctx.assignableProjectId, listProjects: __ctx.listProjects, getProject: __ctx.getProject, getProjectInTx: __ctx.getProjectInTx,
    createProject: __ctx.createProject, updateProject: __ctx.updateProject, completeProject: __ctx.completeProject, reopenProject: __ctx.reopenProject, archiveProject: __ctx.archiveProject, deleteProject: __ctx.deleteProject,
    listMembers: __ctx.listMembers, listShareCandidates: __ctx.listShareCandidates, addMember: __ctx.addMember, updateMember: __ctx.updateMember, removeMember: __ctx.removeMember, roleInTx: __ctx.roleInTx,
  };
}

module.exports = { createProjectRepo, mapProjectRow, PROJECT_SELECT };
