'use strict';

const { installTaskStateProjection } = require('./task-repo/task-state-projection.js');
const { installTaskMutations } = require('./task-repo/task-mutations.js');
const { installTaskLifecycle } = require('./task-repo/task-lifecycle.js');

const { ERROR_CODES, HttpError } = require('../errors');
const {
  LISTS,
  DATE_RE,
  uid,
  normTags,
  clampHours,
  clampPriority,
} = require('../domain');
const { parseJsonCol } = require('../services/history-service');
const { createHistoryDocumentProjector } = require('./history-document-projection');

/**
 * Creates task operations with explicit project assignment guards.
 * @param {object} db Query-capable database handle.
 * @param {{history: object, tags: object, projects: {assertAssignable: Function, assignableProjectId: Function}, access: {
 *   taskVisibilityPredicate: Function, projectMembershipPredicate: Function,
 *   lockTaskProjectTx: Function, lockTaskAccessTx: Function, authorize: Function,
 *   taskRow: Function
 * }, pages?: object|null, links?: object|null}} dependencies Repository collaborators.
 * @returns {object} Task repository methods.
 * @throws {TypeError} When project assignment guards or task access policy are missing.
 */
function createTaskRepo(db, { history, tags, projects, access, pages = null, links = null, preservation = null } = {}) {
  if (typeof projects?.assertAssignable !== 'function' ||
      typeof projects?.assignableProjectId !== 'function') {
    throw new TypeError('Task repository requires project assignment guards.');
  }
  if (typeof access?.taskVisibilityPredicate !== 'function' ||
      typeof access?.projectMembershipPredicate !== 'function' ||
      typeof access?.lockTaskProjectTx !== 'function' ||
      typeof access?.lockTaskAccessTx !== 'function' || typeof access?.authorize !== 'function') {
    throw new TypeError('Task repository requires shared visibility and task-access locking policies.');
  }
  const __ctx = {
    db,
    history,
    tags,
    projects,
    access,
    pages,
    links,
    preservation,
    projectNote: createHistoryDocumentProjector(links, preservation).projectNote,
    assertAssignable: (q, userId, projectId) => projects.assertAssignable(q, userId, projectId),
    assignableProjectId: (q, userId, projectId) => projects.assignableProjectId(q, userId, projectId),
    uid,
    LISTS,
    clampPriority,
    normTags,
    DATE_RE,
    clampHours,
    HttpError,
    ERROR_CODES,
    parseJsonCol,
  };
  for (const install of [installTaskStateProjection, installTaskMutations, installTaskLifecycle]) Object.assign(__ctx, install(__ctx));


  return {
    getState: __ctx.getState,
    createTask: __ctx.createTask,
    getTaskById: __ctx.getTaskById,
    updateTask: __ctx.updateTask,
    deleteTask: __ctx.deleteTask,
    restoreTaskRevision: __ctx.restoreTaskRevision,
    purgeTask: __ctx.purgeTask,
    lockTaskAccessTx: __ctx.lockTaskAccessTx,
  };
}

module.exports = { createTaskRepo };
