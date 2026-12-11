'use strict';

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

function createAdminRoutes({ store, db, updateChecker, systemStatus, upgradeClient, enforceUpgradeRateLimit }) {
  function assertAdmin(session) {
    if (!session || session.authType !== 'cookie' || session.user.role !== 'admin') {
      throw new HttpError(403, ERROR_CODES.FORBIDDEN, 'Administratorrechte erforderlich');
    }
  }

  function assertNotSelf(targetId, userId, message) {
    if (String(targetId) === String(userId)) {
      throw new HttpError(400, ERROR_CODES.SELF_ACTION_FORBIDDEN, message);
    }
  }

  async function audit({ actorUserId, targetUserId, action, details }) {
    await store.recordAudit({ actorUserId, targetUserId, action, details });
  }

  function assertBackupRequest(req, body, expectedMode) {
    if (req.headers['x-mytodos-confirm'] !== 'backup') {
      throw new HttpError(400, ERROR_CODES.UPGRADE_CONFIRMATION_REQUIRED, 'Backup-Bestätigung fehlt');
    }
    if (!body || typeof body.password !== 'string' || !body.password) {
      throw new HttpError(400, ERROR_CODES.UPGRADE_CONFIRMATION_REQUIRED, 'Passwortbestätigung fehlt');
    }
    if (body.mode !== expectedMode) {
      throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, `Backup-Modus muss ${expectedMode} sein`);
    }
  }

  function assertUpgradeRequest(req, body, expectedMode) {
    if (req.headers['x-mytodos-confirm'] !== 'upgrade') {
      throw new HttpError(400, ERROR_CODES.UPGRADE_CONFIRMATION_REQUIRED, 'Upgrade-Bestätigung fehlt');
    }
    const origin = req.headers.origin;
    if (origin) {
      let originHost = null;
      try { originHost = new URL(origin).host; } catch {}
      if (!originHost || originHost !== (req.headers['x-forwarded-host'] || req.headers.host)) {
        throw new HttpError(403, ERROR_CODES.FORBIDDEN, 'Ungültige Herkunft');
      }
    }
    if (!body || typeof body.password !== 'string' || !body.password) {
      throw new HttpError(400, ERROR_CODES.UPGRADE_CONFIRMATION_REQUIRED, 'Passwortbestätigung fehlt');
    }
    if (!UPGRADE_TAG_RE.test(String(body.to || ''))) {
      throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Ungültiger Release-Tag');
    }
    if (body.mode !== expectedMode) {
      throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, `Upgrade-Modus muss ${expectedMode} sein`);
    }
  }

  async function handle({ req, res, method, pathname, url, session, userId }) {
    if (!pathname.startsWith('/api/admin/')) return false;
    assertAdmin(session);

    if (method === 'GET' && pathname === '/api/admin/users') {
      const includeDeleted = url && url.searchParams.get('includeDeleted') === '1';
      const users = await store.listUsers({ includeDeleted });
      sendJson(res, 200, { users });
      return true;
    }

    if (method === 'POST' && pathname === '/api/admin/users') {
      const body = await readJsonBody(req);
      const user = await store.createUser({
        username: body.username,
        displayName: body.displayName || body.username,
        password: body.password,
        role: 'member',
        mustChangePassword: true,
      });
      await audit({
        actorUserId: userId,
        targetUserId: user.id,
        action: 'user.create',
        details: { username: user.username, role: user.role },
      });
      sendJson(res, 201, { user });
      return true;
    }

    let m;
    if (method === 'PATCH' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)$/))) {
      const targetId = decodeParam(m[1]);
      const body = await readJsonBody(req);
      const wantsRole = body.role !== undefined;
      const wantsActive = body.isActive !== undefined;
      if (!wantsRole && !wantsActive) {
        throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Keine Änderung angegeben');
      }
      if (wantsActive && typeof body.isActive !== 'boolean') {
        throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'isActive muss true oder false sein');
      }
      if (String(targetId) === String(userId)) {
        if (wantsActive && !body.isActive) {
          throw new HttpError(400, ERROR_CODES.SELF_ACTION_FORBIDDEN, 'Du kannst dich nicht selbst deaktivieren');
        }
        if (wantsRole && String(body.role) !== 'admin') {
          throw new HttpError(400, ERROR_CODES.SELF_ACTION_FORBIDDEN, 'Du kannst deine eigene Admin-Rolle nicht entfernen');
        }
      }

      let user = null;
      if (wantsRole) {
        user = await store.setUserRole(targetId, body.role);
        await audit({
          actorUserId: userId,
          targetUserId: targetId,
          action: 'user.role_change',
          details: { role: user.role },
        });
      }
      if (wantsActive) {
        user = await store.setUserActive(targetId, !!body.isActive);
        await audit({
          actorUserId: userId,
          targetUserId: targetId,
          action: body.isActive ? 'user.reactivate' : 'user.deactivate',
          details: {},
        });
      }
      sendJson(res, 200, { user });
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)\/password-reset$/))) {
      const targetId = decodeParam(m[1]);
      assertNotSelf(targetId, userId, 'Das eigene Passwort bitte über das Konto ändern');
      const body = await readJsonBody(req);
      const user = await store.resetUserPassword(targetId, body.password);
      await audit({
        actorUserId: userId,
        targetUserId: targetId,
        action: 'user.password_reset',
        details: {},
      });
      sendJson(res, 200, { ok: true, user });
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)\/sessions\/revoke$/))) {
      const targetId = decodeParam(m[1]);
      assertNotSelf(targetId, userId, 'Die eigene Session bitte über das Konto abmelden');
      await store.revokeUserSessions(targetId);
      await audit({
        actorUserId: userId,
        targetUserId: targetId,
        action: 'user.sessions_revoke',
        details: {},
      });
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (method === 'GET' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)\/tokens$/))) {
      const targetId = decodeParam(m[1]);
      const tokens = await store.listApiTokens(targetId);
      sendJson(res, 200, { tokens });
      return true;
    }

    if (method === 'POST' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)\/tokens\/revoke$/))) {
      const targetId = decodeParam(m[1]);
      const count = await store.revokeUserTokens(targetId);
      await audit({
        actorUserId: userId,
        targetUserId: targetId,
        action: 'user.tokens_revoke',
        details: { count },
      });
      sendJson(res, 200, { ok: true, count });
      return true;
    }

    if (method === 'DELETE' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)$/))) {
      const targetId = decodeParam(m[1]);
      assertNotSelf(targetId, userId, 'Du kannst dich nicht selbst löschen');
      await store.softDeleteUser(targetId);
      await audit({
        actorUserId: userId,
        targetUserId: targetId,
        action: 'user.delete',
        details: {},
      });
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (method === 'GET' && pathname === '/api/admin/audit') {
      const limit = url ? url.searchParams.get('limit') : 100;
      const entries = await store.listAudit(limit);
      sendJson(res, 200, { entries });
      return true;
    }

    if (method === 'GET' && pathname === '/api/admin/system') {
      const version = db ? await getVersionInfo(db) : null;
      const defaultBackupDir = systemStatus && systemStatus.backupDir;
      const backupDir = db ? await getBackupDir(db, defaultBackupDir) : defaultBackupDir;
      const status = systemStatus ? systemStatus.read({ backupDir }) : {};
      sendJson(res, 200, {
        version,
        update: updateChecker ? updateChecker.peek() : null,
        backupDir,
        ...status,
      });
      return true;
    }

    if (method === 'PATCH' && pathname === '/api/admin/system/settings') {
      const body = await readJsonBody(req);
      let backupDir;
      try {
        backupDir = await setBackupDir(db, body.backupDir);
      } catch (err) {
        throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, err.message);
      }
      await audit({
        actorUserId: userId,
        action: 'system.backup_dir',
        details: { backupDir },
      });
      sendJson(res, 200, { ok: true, backupDir });
      return true;
    }

    if (method === 'POST' && pathname === '/api/admin/system/backup') {
      if (enforceUpgradeRateLimit) enforceUpgradeRateLimit(req);
      const body = await readJsonBody(req);
      const version = db ? await getVersionInfo(db) : null;
      const expectedMode = version && version.database === 'pg' ? 'podman' : 'local';
      assertBackupRequest(req, body, expectedMode);
      if (!(await store.verifyUserPassword(userId, body.password))) {
        throw new HttpError(403, ERROR_CODES.INVALID_CREDENTIALS, 'Passwort ist falsch');
      }
      if (!upgradeClient || !upgradeClient.enabled) {
        throw new HttpError(503, ERROR_CODES.UPGRADE_HELPER_DISABLED, 'Host-Upgrade-Helper ist nicht konfiguriert');
      }
      const defaultBackupDir = systemStatus && systemStatus.backupDir;
      const backupDir = await getBackupDir(db, defaultBackupDir);
      const result = await upgradeClient.backup({ mode: expectedMode, backupDir });
      await audit({
        actorUserId: userId,
        action: 'system.backup_start',
        details: { mode: expectedMode, backupDir, jobId: result.job ? result.job.id : null },
      });
      sendJson(res, 202, { ok: true, job: result.job || null, backupDir });
      return true;
    }

    if (method === 'GET' && pathname === '/api/admin/system/backup') {
      if (!upgradeClient || !upgradeClient.enabled) {
        sendJson(res, 200, { enabled: false, job: null });
        return true;
      }
      const result = await upgradeClient.status();
      sendJson(res, 200, { enabled: true, job: result.job || null });
      return true;
    }

    if (method === 'POST' && pathname === '/api/admin/system/upgrade') {
      if (enforceUpgradeRateLimit) enforceUpgradeRateLimit(req);
      const body = await readJsonBody(req);
      const version = db ? await getVersionInfo(db) : null;
      const expectedMode = version && version.database === 'pg' ? 'podman' : 'local';
      assertUpgradeRequest(req, body, expectedMode);
      if (!(await store.verifyUserPassword(userId, body.password))) {
        throw new HttpError(403, ERROR_CODES.INVALID_CREDENTIALS, 'Passwort ist falsch');
      }
      if (!upgradeClient || !upgradeClient.enabled) {
        throw new HttpError(503, ERROR_CODES.UPGRADE_HELPER_DISABLED, 'Host-Upgrade-Helper ist nicht konfiguriert');
      }
      const result = await upgradeClient.start({ to: body.to, mode: expectedMode });
      await audit({
        actorUserId: userId,
        action: 'system.upgrade_start',
        details: { to: body.to, mode: expectedMode, jobId: result.job ? result.job.id : null },
      });
      sendJson(res, 202, { ok: true, job: result.job || null });
      return true;
    }

    if (method === 'GET' && pathname === '/api/admin/system/upgrade') {
      if (!upgradeClient || !upgradeClient.enabled) {
        sendJson(res, 200, { enabled: false, job: null });
        return true;
      }
      const result = await upgradeClient.status();
      sendJson(res, 200, { enabled: true, job: result.job || null });
      return true;
    }

    if (method === 'POST' && pathname === '/api/admin/system/update-check') {
      const version = db ? await getVersionInfo(db) : null;
      const update = updateChecker
        ? await updateChecker.check({ currentVersion: version ? version.appVersion : null, force: true })
        : { enabled: false, latest: null, updateAvailable: false };
      await audit({
        actorUserId: userId,
        action: 'system.update_check',
        details: { updateAvailable: !!update.updateAvailable, error: update.error || null },
      });
      sendJson(res, 200, { update });
      return true;
    }

    return false;
  }

  return { handle };
}

module.exports = { createAdminRoutes };
