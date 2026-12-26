'use strict';

const { installAdminRoutesFn01 } = require('./admin/admin-routes-fn-01.js');
const { installAdminRoutesFn02 } = require('./admin/admin-routes-fn-02.js');

const { ERROR_CODES, HttpError } = require('../errors');
const { sendJson, readJsonBody, decodeParam } = require('../http');
const { getVersionInfo } = require('../version');
const { getBackupDir, setBackupDir } = require('../settings');

/**
 * Admin-only user administration.
 *
 * Deliberately cookie-only: MCP/API tokens are scoped to task automation and
 * must not be able to create or deactivate users.
 */
const UPGRADE_TAG_RE = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function createAdminRoutes({ store, db, sse, updateChecker, systemStatus, upgradeClient, enforceUpgradeRateLimit }) {
  const __ctx = {
    store,
    db,
    sse,
    updateChecker,
    systemStatus,
    upgradeClient,
    enforceUpgradeRateLimit,
    HttpError,
    ERROR_CODES,
    UPGRADE_TAG_RE,
    sendJson,
    readJsonBody,
    decodeParam,
    getVersionInfo,
    getBackupDir,
    setBackupDir,
  };
  for (const install of [installAdminRoutesFn01, installAdminRoutesFn02]) Object.assign(__ctx, install(__ctx));



  return { handle: __ctx.handle };
}

module.exports = { createAdminRoutes };
