'use strict';

const crypto = require('crypto');

const COOKIE_NAME = 'mytodos_session';
const DEFAULT_TTL_SEC = 60 * 60 * 24 * 30; // 30 Tage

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

function createSessionValue(userId, secret, ttlSeconds = DEFAULT_TTL_SEC, sessionVersion = 0) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sv = Math.max(0, Number(sessionVersion) || 0);
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp, sv }), 'utf8').toString('base64url');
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
    // Old cookies without a version are treated as version 0 for a smooth upgrade.
    parsed.sv = Math.max(0, Number(parsed.sv) || 0);
    return parsed;
  } catch {
    return null;
  }
}

function isSecureRequest(req, cookieSecure = process.env.COOKIE_SECURE || 'auto', trustProxy = process.env.TRUST_PROXY === 'true') {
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
  const val = createSessionValue(userId, secret, opts.ttlSeconds || DEFAULT_TTL_SEC, opts.sessionVersion || 0);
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


module.exports = {
  COOKIE_NAME, DEFAULT_TTL_SEC, parseCookies, createSessionValue, verifySessionValue,
  isSecureRequest, formatSessionCookie, formatClearSessionCookie,
};
