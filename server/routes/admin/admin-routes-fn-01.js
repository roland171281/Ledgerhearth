'use strict';

/**
 * Factory module createAdminRoutes: functions (admin-routes-fn-01).
 */

function installAdminRoutesFn01(__ctx) {
  
    async function assertAdmin(session, userId) {
      return assertSystemAction(session, userId, 'system.admin.access');
    }

    async function assertSystemAction(session, userId, action) {
      const allowed = await __ctx.policy.authorize(null, {
        userId, action,
        resource: { type: 'system', id: 'admin' },
        authType: session?.authType, actorRole: session?.user?.role,
      });
      if (!allowed) {
        throw new __ctx.HttpError(403, __ctx.ERROR_CODES.FORBIDDEN, 'Administratorrechte erforderlich');
      }
    }
  
  
  
    function assertNotSelf(targetId, userId, message) {
      if (String(targetId) === String(userId)) {
        throw new __ctx.HttpError(400, __ctx.ERROR_CODES.SELF_ACTION_FORBIDDEN, message);
      }
    }
  
  
  
    async function audit({ actorUserId, targetUserId, action, details }) {
      await __ctx.store.recordAudit({ actorUserId, targetUserId, action, details });
    }
  
  
  
    function assertBackupRequest(req, body, expectedMode) {
      if (req.headers['x-mytodos-confirm'] !== 'backup') {
        throw new __ctx.HttpError(400, __ctx.ERROR_CODES.UPGRADE_CONFIRMATION_REQUIRED, 'Backup-Bestätigung fehlt');
      }
      if (!body || typeof body.password !== 'string' || !body.password) {
        throw new __ctx.HttpError(400, __ctx.ERROR_CODES.UPGRADE_CONFIRMATION_REQUIRED, 'Passwortbestätigung fehlt');
      }
      if (body.mode !== expectedMode) {
        throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, `Backup-Modus muss ${expectedMode} sein`);
      }
    }
  
  
  
    function assertUpgradeRequest(req, body, expectedMode) {
      if (req.headers['x-mytodos-confirm'] !== 'upgrade') {
        throw new __ctx.HttpError(400, __ctx.ERROR_CODES.UPGRADE_CONFIRMATION_REQUIRED, 'Upgrade-Bestätigung fehlt');
      }
      const origin = req.headers.origin;
      if (origin) {
        let originHost = null;
        try { originHost = new URL(origin).host; } catch {}
        if (!originHost || originHost !== (req.headers['x-forwarded-host'] || req.headers.host)) {
          throw new __ctx.HttpError(403, __ctx.ERROR_CODES.FORBIDDEN, 'Ungültige Herkunft');
        }
      }
      if (!body || typeof body.password !== 'string' || !body.password) {
        throw new __ctx.HttpError(400, __ctx.ERROR_CODES.UPGRADE_CONFIRMATION_REQUIRED, 'Passwortbestätigung fehlt');
      }
      if (!__ctx.UPGRADE_TAG_RE.test(String(body.to || ''))) {
        throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Ungültiger Release-Tag');
      }
      if (body.mode !== expectedMode) {
        throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, `Upgrade-Modus muss ${expectedMode} sein`);
      }
    }

  return { assertAdmin, assertSystemAction, assertNotSelf, audit, assertBackupRequest, assertUpgradeRequest };
}

module.exports = { installAdminRoutesFn01 };
