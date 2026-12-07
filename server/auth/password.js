'use strict';

const crypto = require('crypto');
const { ERROR_CODES, HttpError } = require('../errors');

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


module.exports = { hashPassword, verifyPassword, hashToken, generateApiToken };
