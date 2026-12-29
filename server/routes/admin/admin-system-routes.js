'use strict';

/**
 * System status, backup, upgrade, and update routes for the admin API.
 */

function installAdminSystemRoutes(__ctx) {
  async function handleSystemRoutes({ req, res, method, pathname, url, session, userId }) {
      if (method === 'GET' && pathname === '/api/admin/system') {
        const version = __ctx.db ? await __ctx.getVersionInfo(__ctx.db) : null;
        const defaultBackupDir = __ctx.systemStatus && __ctx.systemStatus.backupDir;
        const backupDir = __ctx.db ? await __ctx.getBackupDir(__ctx.db, defaultBackupDir) : defaultBackupDir;
        const status = __ctx.systemStatus ? __ctx.systemStatus.read({ backupDir }) : {};
        __ctx.sendJson(res, 200, {
          version,
          update: __ctx.updateChecker ? __ctx.updateChecker.peek() : null,
          backupDir,
          ...status,
        });
        return true;
      }
  
      if (method === 'PATCH' && pathname === '/api/admin/system/settings') {
        await __ctx.assertSystemAction(session, userId, 'system.backup.configure');
        const body = await __ctx.readJsonBody(req);
        let backupDir;
        try {
          backupDir = await __ctx.setBackupDir(__ctx.db, body.backupDir);
        } catch (err) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, err.message);
        }
        await __ctx.audit({
          actorUserId: userId,
          action: 'system.backup_dir',
          details: { backupDir },
        });
        __ctx.sendJson(res, 200, { ok: true, backupDir });
        return true;
      }
  
      if (method === 'POST' && pathname === '/api/admin/system/backup') {
        await __ctx.assertSystemAction(session, userId, 'system.backup.start');
        if (__ctx.enforceUpgradeRateLimit) __ctx.enforceUpgradeRateLimit(req);
        const body = await __ctx.readJsonBody(req);
        const version = __ctx.db ? await __ctx.getVersionInfo(__ctx.db) : null;
        const expectedMode = version && version.database === 'pg' ? 'podman' : 'local';
        __ctx.assertBackupRequest(req, body, expectedMode);
        if (!(await __ctx.store.verifyUserPassword(userId, body.password))) {
          throw new __ctx.HttpError(403, __ctx.ERROR_CODES.INVALID_CREDENTIALS, 'Passwort ist falsch');
        }
        if (!__ctx.upgradeClient || !__ctx.upgradeClient.enabled) {
          throw new __ctx.HttpError(503, __ctx.ERROR_CODES.UPGRADE_HELPER_DISABLED, 'Host-Upgrade-Helper ist nicht konfiguriert');
        }
        const defaultBackupDir = __ctx.systemStatus && __ctx.systemStatus.backupDir;
        const backupDir = await __ctx.getBackupDir(__ctx.db, defaultBackupDir);
        const result = await __ctx.upgradeClient.backup({ mode: expectedMode, backupDir });
        await __ctx.audit({
          actorUserId: userId,
          action: 'system.backup_start',
          details: { mode: expectedMode, backupDir, jobId: result.job ? result.job.id : null },
        });
        __ctx.sendJson(res, 202, { ok: true, job: result.job || null, backupDir });
        return true;
      }
  
      if (method === 'GET' && pathname === '/api/admin/system/backup') {
        await __ctx.assertSystemAction(session, userId, 'system.backup.read');
        if (!__ctx.upgradeClient || !__ctx.upgradeClient.enabled) {
          __ctx.sendJson(res, 200, { enabled: false, job: null });
          return true;
        }
        const result = await __ctx.upgradeClient.status();
        __ctx.sendJson(res, 200, { enabled: true, job: result.job || null });
        return true;
      }
  
      if (method === 'POST' && pathname === '/api/admin/system/upgrade') {
        if (__ctx.enforceUpgradeRateLimit) __ctx.enforceUpgradeRateLimit(req);
        const body = await __ctx.readJsonBody(req);
        const version = __ctx.db ? await __ctx.getVersionInfo(__ctx.db) : null;
        const expectedMode = version && version.database === 'pg' ? 'podman' : 'local';
        __ctx.assertUpgradeRequest(req, body, expectedMode);
        if (!(await __ctx.store.verifyUserPassword(userId, body.password))) {
          throw new __ctx.HttpError(403, __ctx.ERROR_CODES.INVALID_CREDENTIALS, 'Passwort ist falsch');
        }
        if (!__ctx.upgradeClient || !__ctx.upgradeClient.enabled) {
          throw new __ctx.HttpError(503, __ctx.ERROR_CODES.UPGRADE_HELPER_DISABLED, 'Host-Upgrade-Helper ist nicht konfiguriert');
        }
        const result = await __ctx.upgradeClient.start({ to: body.to, mode: expectedMode });
        await __ctx.audit({
          actorUserId: userId,
          action: 'system.upgrade_start',
          details: { to: body.to, mode: expectedMode, jobId: result.job ? result.job.id : null },
        });
        __ctx.sendJson(res, 202, { ok: true, job: result.job || null });
        return true;
      }
  
      if (method === 'GET' && pathname === '/api/admin/system/upgrade') {
        if (!__ctx.upgradeClient || !__ctx.upgradeClient.enabled) {
          __ctx.sendJson(res, 200, { enabled: false, job: null });
          return true;
        }
        const result = await __ctx.upgradeClient.status();
        __ctx.sendJson(res, 200, { enabled: true, job: result.job || null });
        return true;
      }
  
      if (method === 'POST' && pathname === '/api/admin/system/update-check') {
        const version = __ctx.db ? await __ctx.getVersionInfo(__ctx.db) : null;
        const update = __ctx.updateChecker
          ? await __ctx.updateChecker.check({ currentVersion: version ? version.appVersion : null, force: true })
          : { enabled: false, latest: null, updateAvailable: false };
        await __ctx.audit({
          actorUserId: userId,
          action: 'system.update_check',
          details: { updateAvailable: !!update.updateAvailable, error: update.error || null },
        });
        __ctx.sendJson(res, 200, { update });
        return true;
      }
  
    return false;
  }

  return { handleSystemRoutes };
}

module.exports = { installAdminSystemRoutes };
