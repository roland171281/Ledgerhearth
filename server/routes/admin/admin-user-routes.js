'use strict';

/**
 * User administration and audit routes for the admin API.
 */

function installAdminUserRoutes(__ctx) {
  async function handleUserRoutes({ req, res, method, pathname, url, session, userId }) {
      if (method === 'GET' && pathname === '/api/admin/users') {
        const includeDeleted = url && url.searchParams.get('includeDeleted') === '1';
        const users = await __ctx.store.listUsers({ includeDeleted });
        __ctx.sendJson(res, 200, { users });
        return true;
      }
  
      if (method === 'POST' && pathname === '/api/admin/users') {
        const body = await __ctx.readJsonBody(req);
        const user = await __ctx.store.createUser({
          username: body.username,
          displayName: body.displayName || body.username,
          password: body.password,
          role: 'member',
          mustChangePassword: true,
        });
        await __ctx.audit({
          actorUserId: userId,
          targetUserId: user.id,
          action: 'user.create',
          details: { username: user.username, role: user.role },
        });
        __ctx.sendJson(res, 201, { user });
        return true;
      }
  
      let m;
      if (method === 'PATCH' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)$/))) {
        const targetId = __ctx.decodeParam(m[1]);
        const body = await __ctx.readJsonBody(req);
        const wantsRole = body.role !== undefined;
        const wantsActive = body.isActive !== undefined;
        if (!wantsRole && !wantsActive) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Keine Änderung angegeben');
        }
        if (wantsActive && typeof body.isActive !== 'boolean') {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'isActive muss true oder false sein');
        }
        if (String(targetId) === String(userId)) {
          if (wantsActive && !body.isActive) {
            throw new __ctx.HttpError(400, __ctx.ERROR_CODES.SELF_ACTION_FORBIDDEN, 'Du kannst dich nicht selbst deaktivieren');
          }
          if (wantsRole && String(body.role) !== 'admin') {
            throw new __ctx.HttpError(400, __ctx.ERROR_CODES.SELF_ACTION_FORBIDDEN, 'Du kannst deine eigene Admin-Rolle nicht entfernen');
          }
        }
  
        let user = null;
        if (wantsRole) {
          user = await __ctx.store.setUserRole(targetId, body.role);
          await __ctx.audit({
            actorUserId: userId,
            targetUserId: targetId,
            action: 'user.role_change',
            details: { role: user.role },
          });
        }
        if (wantsActive) {
          user = await __ctx.store.setUserActive(targetId, !!body.isActive);
          if (!body.isActive) __ctx.sse.closeUser(targetId);
          await __ctx.audit({
            actorUserId: userId,
            targetUserId: targetId,
            action: body.isActive ? 'user.reactivate' : 'user.deactivate',
            details: {},
          });
        }
        __ctx.sendJson(res, 200, { user });
        return true;
      }
  
      if (method === 'POST' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)\/password-reset$/))) {
        await __ctx.assertSystemAction(session, userId, 'system.account.recover');
        const targetId = __ctx.decodeParam(m[1]);
        __ctx.assertNotSelf(targetId, userId, 'Das eigene Passwort bitte über das Konto ändern');
        const body = await __ctx.readJsonBody(req);
        const user = await __ctx.store.resetUserPassword(targetId, body.password);
        __ctx.sse.closeUser(targetId);
        await __ctx.audit({
          actorUserId: userId,
          targetUserId: targetId,
          action: 'user.password_reset',
          details: {},
        });
        __ctx.sendJson(res, 200, { ok: true, user });
        return true;
      }
  
      if (method === 'POST' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)\/sessions\/revoke$/))) {
        const targetId = __ctx.decodeParam(m[1]);
        __ctx.assertNotSelf(targetId, userId, 'Die eigene Session bitte über das Konto abmelden');
        await __ctx.store.revokeUserSessions(targetId);
        __ctx.sse.closeUser(targetId);
        await __ctx.audit({
          actorUserId: userId,
          targetUserId: targetId,
          action: 'user.sessions_revoke',
          details: {},
        });
        __ctx.sendJson(res, 200, { ok: true });
        return true;
      }
  
      if (method === 'GET' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)\/tokens$/))) {
        const targetId = __ctx.decodeParam(m[1]);
        const tokens = await __ctx.store.listApiTokens(targetId);
        __ctx.sendJson(res, 200, { tokens });
        return true;
      }
  
      if (method === 'POST' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)\/tokens\/revoke$/))) {
        const targetId = __ctx.decodeParam(m[1]);
        const count = await __ctx.store.revokeUserTokens(targetId);
        __ctx.sse.closeUser(targetId);
        await __ctx.audit({
          actorUserId: userId,
          targetUserId: targetId,
          action: 'user.tokens_revoke',
          details: { count },
        });
        __ctx.sendJson(res, 200, { ok: true, count });
        return true;
      }
  
      if (method === 'DELETE' && (m = pathname.match(/^\/api\/admin\/users\/([^/]+)$/))) {
        const targetId = __ctx.decodeParam(m[1]);
        __ctx.assertNotSelf(targetId, userId, 'Du kannst dich nicht selbst löschen');
        await __ctx.store.softDeleteUser(targetId);
        __ctx.sse.closeUser(targetId);
        await __ctx.audit({
          actorUserId: userId,
          targetUserId: targetId,
          action: 'user.delete',
          details: {},
        });
        __ctx.sendJson(res, 200, { ok: true });
        return true;
      }
  
      if (method === 'GET' && pathname === '/api/admin/audit') {
        const limit = url ? url.searchParams.get('limit') : 100;
        const entries = await __ctx.store.listAudit(limit);
        __ctx.sendJson(res, 200, { entries });
        return true;
      }
  
    return false;
  }

  return { handleUserRoutes };
}

module.exports = { installAdminUserRoutes };
