'use strict';

const crypto = require('crypto');
const { hashToken } = require('./password');
const { COOKIE_NAME, parseCookies, verifySessionValue, formatSessionCookie, formatClearSessionCookie } = require('./session');

function createAuthManager(store, options = {}) {
  const secret = options.sessionSecret || process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

  async function authenticateRequest(req) {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const raw = authHeader.slice(7).trim();
      if (raw) {
        const tokenHash = hashToken(raw);
        const user = await store.getUserByTokenHash(tokenHash);
        if (user && user.is_active) {
          return { user, authType: 'token' };
        }
      }
      return null;
    }

    const cookies = parseCookies(req.headers.cookie);
    const sessionRaw = cookies[COOKIE_NAME];
    const verified = verifySessionValue(sessionRaw, secret);
    if (!verified) return null;

    const user = await store.getUserById(verified.uid);
    if (!user || !user.is_active) return null;
    return { user, authType: 'cookie' };
  }

  return {
    secret,
    authenticateRequest,
    formatSessionCookie: (req, userId) => formatSessionCookie(req, userId, secret, options),
    formatClearSessionCookie: (req) => formatClearSessionCookie(req, options),
  };
}

module.exports = { createAuthManager };
