'use strict';

const { ERROR_CODES, HttpError } = require('../errors');
const { sendJson, readJsonBody, decodeParam } = require('../http');
const { getVersionInfo } = require('../version');

/**
 * Admin-only user administration.
 *
 * Deliberately cookie-only: MCP/API tokens are scoped to task automation and
 * must not be able to create or deactivate users.
 */
function createAdminRoutes({ store, db, updateChecker, systemStatus }) {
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
      const status = systemStatus ? systemStatus.read() : {};
      sendJson(res, 200, {
        version,
        update: updateChecker ? updateChecker.peek() : null,
        ...status,
      });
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
