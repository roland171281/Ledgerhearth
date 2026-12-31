'use strict';

const { installAdminRouteGuards } = require('./admin/admin-route-guards.js');
const { installAdminUserRoutes } = require('./admin/admin-user-routes.js');
const { installAdminSystemRoutes } = require('./admin/admin-system-routes.js');
const { installAdminRouteDispatcher } = require('./admin/admin-route-dispatcher.js');

const { ERROR_CODES, HttpError } = require('../errors');
const { sendJson, readJsonBody, decodeParam } = require('../http');
const { getVersionInfo } = require('../version');
const { getBackupDir, setBackupDir } = require('../settings');

/**
 * Admin-only user administration.
 *
 * Deliberately cookie-only: MCP/API tokens are scoped to task automation and
 * must not be able to create or deactivate users.
 * @param {{store: object, policy: {authorize: Function}}} dependencies Route dependencies.
 * @returns {{handle: Function}} Admin route handler.
 * @throws {TypeError} When the shared authorization policy is missing.
 */
const UPGRADE_TAG_RE = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function createAdminRoutes({ store, policy, db, sse, updateChecker, systemStatus, upgradeClient, enforceUpgradeRateLimit }) {
  if (typeof policy?.authorize !== 'function') {
    throw new TypeError('createAdminRoutes requires the shared authorization policy');
  }
  const __ctx = {
    store,
    policy,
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
  for (const install of [installAdminRouteGuards, installAdminUserRoutes, installAdminSystemRoutes, installAdminRouteDispatcher]) {
    Object.assign(__ctx, install(__ctx));
  }



  return { handle: __ctx.handle };
}

module.exports = { createAdminRoutes };
