'use strict';

const crypto = require('crypto');
const { hashToken } = require('./password');
const { COOKIE_NAME, parseCookies, verifySessionValue, formatSessionCookie, formatClearSessionCookie } = require('./session');

function createAuthManager(store, options = {}) {
  const secret = options.sessionSecret || process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

  async function authenticateRequest(req) {
    const authHeader = req.headers.authorization || '';
    const bearerPrefix = authHeader.match(/^Bearer\s+/i)?.[0];
    if (bearerPrefix) {
      const raw = authHeader.slice(bearerPrefix.length).trim();
      if (raw) {
        const tokenHash = hashToken(raw);
        const user = await store.getUserByTokenHash(tokenHash);
        if (user && user.is_active && !user.deleted_at) {
          const { apiTokenId, ...safeUser } = user;
          return { user: safeUser, authType: 'token', ...(apiTokenId ? { tokenId: apiTokenId } : {}) };
        }
      }
      return null;
    }

    const cookies = parseCookies(req.headers.cookie);
    const sessionRaw = cookies[COOKIE_NAME];
    const verified = verifySessionValue(sessionRaw, secret);
    if (!verified) return null;

    const user = await store.getUserById(verified.uid);
    if (!user || !user.is_active || user.deleted_at) return null;
    if (Number(verified.sv || 0) !== Number(user.session_version || 0)) return null;
    return { user, authType: 'cookie' };
  }

  return {
    secret,
    authenticateRequest,
    formatSessionCookie: (req, userId, sessionVersion = 0) =>
      formatSessionCookie(req, userId, secret, { ...options, sessionVersion }),
    formatClearSessionCookie: (req) => formatClearSessionCookie(req, options),
  };
}

module.exports = { createAuthManager };
