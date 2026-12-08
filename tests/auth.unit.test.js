'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  hashPassword,
  verifyPassword,
  hashToken,
  generateApiToken,
  createSessionValue,
  verifySessionValue,
  parseCookies,
  createAuthManager,
} = require('../server/auth');

test('hashPassword/verifyPassword: akzeptiert korrektes Passwort und lehnt falsches ab', () => {
  // Security-critical: password hashing must be verifiable but reject wrong passwords.
  const hash = hashPassword('geheim123');
  assert.match(hash, /^scrypt:[a-f0-9]+:[a-f0-9]+$/);
  assert.equal(verifyPassword('geheim123', hash), true);
  assert.equal(verifyPassword('falsch', hash), false);
});

test('hashPassword: rejects too-short passwords', () => {
  // Input validation must be consistent with the API error message.
  assert.throws(() => hashPassword('abc'), /mindestens 4 Zeichen/);
});

test('verifyPassword: ist robust gegen kaputte/fehlende Hashes', () => {
  // Must not throw on corrupt data, but safely return "false".
  assert.equal(verifyPassword('x', null), false);
  assert.equal(verifyPassword('x', ''), false);
  assert.equal(verifyPassword('x', 'plain'), false);
  assert.equal(verifyPassword('x', 'scrypt:broken'), false);
  assert.equal(verifyPassword('x', 'scrypt:aa:zz'), false); // invalid hex
});

test('hashToken/generateApiToken: token is random, hashable and stably verifiable', () => {
  // API tokens are stored hashed only; the raw value must be unique and comparable.
  const t1 = generateApiToken();
  const t2 = generateApiToken();
  assert.match(t1, /^mtd_[A-Za-z0-9_-]+$/);
  assert.notEqual(t1, t2);
  assert.equal(hashToken(t1), hashToken(t1));
  assert.notEqual(hashToken(t1), hashToken(t2));
  assert.match(hashToken(t1), /^[a-f0-9]{64}$/);
});

test('createSessionValue/verifySessionValue: valid session is accepted', () => {
  // Session cookies must be signed and readable again after signature verification.
  const secret = 'test-secret';
  const value = createSessionValue('user-1', secret, 60);
  const verified = verifySessionValue(value, secret);
  assert.ok(verified);
  assert.equal(verified.uid, 'user-1');
  assert.equal(verified.sv, 0);
  assert.ok(verified.exp > Math.floor(Date.now() / 1000));
});

test('createSessionValue/verifySessionValue: manipulierte oder fremde Signatur wird abgelehnt', () => {
  // Prevents session forgery via changed payload or wrong secret.
  const secret = 'test-secret';
  const value = createSessionValue('user-1', secret, 60);
  const [payload, sig] = value.split('.');
  const tamperedPayload = Buffer.from(JSON.stringify({ uid: 'admin', exp: Math.floor(Date.now() / 1000) + 9999 })).toString('base64url');
  assert.equal(verifySessionValue(`${tamperedPayload}.${sig}`, secret), null);
  assert.equal(verifySessionValue(value, 'other-secret'), null);
  assert.equal(verifySessionValue('kaputt', secret), null);
  assert.equal(verifySessionValue('', secret), null);
});

test('verifySessionValue: abgelaufene Session wird abgelehnt', () => {
  // Expired sessions must no longer be accepted (timeout protection).
  const secret = 'test-secret';
  const expired = createSessionValue('user-1', secret, -10);
  assert.equal(verifySessionValue(expired, secret), null);
});


test('createAuthManager: Bearer-Token und Session-Cookie werden korrekt aufgelöst', async () => {
  const user = { id: 'user-1', username: 'alice', is_active: true };
  const store = {
    getUserByTokenHash: async (hash) => (hash === hashToken('mtd_test') ? user : null),
    getUserById: async (id) => (id === user.id ? user : null),
  };
  const auth = createAuthManager(store, { sessionSecret: 'unit-secret' });

  const bearer = await auth.authenticateRequest({ headers: { authorization: 'Bearer mtd_test' } });
  assert.deepEqual(bearer, { user, authType: 'token' });

  const missing = await auth.authenticateRequest({ headers: { authorization: 'Bearer falsch' } });
  assert.equal(missing, null);

  const cookieHeader = auth.formatSessionCookie({ headers: {}, socket: {} }, user.id);
  const session = await auth.authenticateRequest({ headers: { cookie: cookieHeader } });
  assert.deepEqual(session, { user, authType: 'cookie' });
});

test('createAuthManager: session version invalidates older cookies', async () => {
  const user = { id: 'user-1', username: 'alice', is_active: true, session_version: 2 };
  const store = {
    getUserByTokenHash: async () => null,
    getUserById: async () => user,
  };
  const auth = createAuthManager(store, { sessionSecret: 'unit-secret' });
  const current = auth.formatSessionCookie({ headers: {}, socket: {} }, user.id, 2);
  assert.ok(await auth.authenticateRequest({ headers: { cookie: current } }));
  const old = auth.formatSessionCookie({ headers: {}, socket: {} }, user.id, 1);
  assert.equal(await auth.authenticateRequest({ headers: { cookie: old } }), null);
  const legacy = createSessionValue(user.id, 'unit-secret', 60);
  assert.equal(await auth.authenticateRequest({
    headers: { cookie: 'mytodos_session=' + encodeURIComponent(legacy) },
  }), null, 'legacy version 0 must not match session version 2');
});

test('createAuthManager: abgelaufenes Cookie und unbekannter User werden abgelehnt', async () => {
  const store = {
    getUserByTokenHash: async () => null,
    getUserById: async () => null,
  };
  const auth = createAuthManager(store, { sessionSecret: 'unit-secret' });
  const expired = createSessionValue('user-1', 'unit-secret', -10);
  const header = 'mytodos_session=' + encodeURIComponent(expired);
  assert.equal(await auth.authenticateRequest({ headers: { cookie: header } }), null);
});

test('formatSessionCookie: Secure nur hinter HTTPS/Proxy', () => {
  const auth = createAuthManager({}, { sessionSecret: 'unit-secret', trustProxy: false });
  const plain = auth.formatSessionCookie({ headers: {}, socket: {} }, 'user-1');
  const spoofed = auth.formatSessionCookie({ headers: { 'x-forwarded-proto': 'https' }, socket: {} }, 'user-1');
  assert.doesNotMatch(plain, /; Secure/);
  assert.doesNotMatch(spoofed, /; Secure/, 'proxy headers must be ignored by default');

  const trusted = createAuthManager({}, { sessionSecret: 'unit-secret', trustProxy: true });
  const secure = trusted.formatSessionCookie({ headers: { 'x-forwarded-proto': 'https' }, socket: {} }, 'user-1');
  assert.match(secure, /; Secure/);
  assert.equal(parseCookies(plain).mytodos_session.length > 0, true);
});
