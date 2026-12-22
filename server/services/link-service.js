'use strict';

/** Facade for the derived internal-link index and its ACL-aware queries. */

const { uid } = require('../domain');
const { ERROR_CODES, HttpError } = require('../errors');
const documents = require('./documents');
const { extractInternalLinks } = require('./documents/internal-links');
const { installLinkServiceCore } = require('./link-service/link-service-core');
const { installLinkServiceQueries } = require('./link-service/link-service-queries');

const OBJECT_TYPES = new Set(['task', 'project', 'project_page']);

function createLinkService(db, { access }) {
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
    listForward: __ctx.listForward,
    listBacklinks: __ctx.listBacklinks,
  };
}

module.exports = { createLinkService, OBJECT_TYPES };
