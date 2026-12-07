'use strict';

const crypto = require('crypto');
const { ERROR_CODES, HttpError } = require('./errors');

const COOKIE_NAME = 'mytodos_session';
const DEFAULT_TTL_SEC = 60 * 60 * 24 * 30; // 30 Tage

function hashPassword(password) {
  const pw = String(password || '');
  if (pw.length < 4) {
    throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Passwort muss mindestens 4 Zeichen lang sein');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hex] = parts;
  try {
    const actual = crypto.scryptSync(String(password || ''), salt, 64);
    const expected = Buffer.from(hex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function generateApiToken() {
  return 'mtd_' + crypto.randomBytes(24).toString('base64url');
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function signPayload(b64, secret) {
  return crypto.createHmac('sha256', secret).update(b64).digest('base64url');
}

function createSessionValue(userId, secret, ttlSeconds = DEFAULT_TTL_SEC) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp }), 'utf8').toString('base64url');
  const sig = signPayload(payload, secret);
  return `${payload}.${sig}`;
}

function verifySessionValue(value, secret) {
  if (!value || typeof value !== 'string') return null;
  const dot = value.indexOf('.');
  if (dot <= 0) return null;
  const payload = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  const expected = signPayload(payload, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || !parsed.uid || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isSecureRequest(req, cookieSecure = process.env.COOKIE_SECURE || 'auto', trustProxy = process.env.TRUST_PROXY !== 'false') {
  if (cookieSecure === 'true') return true;
  if (cookieSecure === 'false') return false;
  if (req.socket && req.socket.encrypted) return true;
  if (trustProxy) {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (proto === 'https') return true;
  }
  return false;
}

function formatSessionCookie(req, userId, secret, opts = {}) {
  const val = createSessionValue(userId, secret, opts.ttlSeconds || DEFAULT_TTL_SEC);
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(val)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${opts.ttlSeconds || DEFAULT_TTL_SEC}`,
  ];
  if (isSecureRequest(req, opts.cookieSecure, opts.trustProxy)) attrs.push('Secure');
  return attrs.join('; ');
}

function formatClearSessionCookie(req, opts = {}) {
  const attrs = [`${COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecureRequest(req, opts.cookieSecure, opts.trustProxy)) attrs.push('Secure');
  return attrs.join('; ');
}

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

module.exports = {
  COOKIE_NAME,
  hashPassword,
  verifyPassword,
  hashToken,
  generateApiToken,
  createSessionValue,
  verifySessionValue,
  createAuthManager,
};
