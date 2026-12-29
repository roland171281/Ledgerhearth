'use strict';

/** Facade for the derived internal-link index and its ACL-aware queries. */

const { uid } = require('../domain');
const { ERROR_CODES, HttpError } = require('../errors');
const documents = require('./documents');
const { extractInternalLinks } = require('./documents/internal-links');
const { installLinkServiceCore } = require('./link-service/link-service-core');
const { installLinkServiceQueries } = require('./link-service/link-service-queries');

const OBJECT_TYPES = new Set(['task', 'project', 'project_page']);

/**
 * Creates the link index service with centralized object-read authorization.
 * @param {object} db Query-capable database handle.
 * @param {{access: {authorize: Function}}} dependencies Shared authorization policy.
 * @returns {object} Link index and authorized target query methods.
 * @throws {TypeError} When the shared authorization policy is missing.
 */
function createLinkService(db, { access } = {}) {
  if (typeof access?.authorize !== 'function') {
    throw new TypeError('Link service requires the shared authorization policy.');
  }
  const __ctx = {
    db,
    access,
    documents,
    extractInternalLinks,
    OBJECT_TYPES,
    uid,
    ERROR_CODES,
    HttpError,
  };
  for (const install of [installLinkServiceCore, installLinkServiceQueries]) {
    Object.assign(__ctx, install(__ctx));
  }
  return {
    syncSource: __ctx.syncSource,
    cleanupObject: __ctx.cleanupObject,
    cleanupProject: __ctx.cleanupProject,
    repairObjectLinks: __ctx.repairObjectLinks,
    backfillLinks: __ctx.backfillLinks,
    listTargets: __ctx.listTargets,
    resolveLinkTarget: __ctx.resolveLinkTarget,
    resolveLinkTargetFor: __ctx.resolveLinkTargetFor,
    listForward: __ctx.listForward,
    listBacklinks: __ctx.listBacklinks,
  };
}

module.exports = { createLinkService, OBJECT_TYPES };
