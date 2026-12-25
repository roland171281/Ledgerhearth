'use strict';

/** Named allow/deny cases for cookie and bearer authentication boundaries. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { COOKIE_NAME, createAuthManager, createSessionValue, hashToken } = require('../server/auth');

const SECRET = 'auth-boundary-test-secret';
const USER = { id: 'u1', username: 'alice', is_active: true, session_version: 2 };

function makeAuth(overrides = {}) {
  const calls = [];
  const store = {
    async getUserByTokenHash(hash) {
      calls.push(['token', hash]);
      return Object.hasOwn(overrides, 'tokenUser') ? overrides.tokenUser : USER;
    },
    async getUserById(id) {
      calls.push(['cookie', id]);
      return Object.hasOwn(overrides, 'cookieUser') ? overrides.cookieUser : USER;
    },
  };
  return { auth: createAuthManager(store, { sessionSecret: SECRET }), calls };
}

function cookie(value) {
  return `${COOKIE_NAME}=${encodeURIComponent(value)}`;
}

test('auth matrix: active bearer allows and takes precedence over a valid cookie', async () => {
  const { auth, calls } = makeAuth();
  const validCookie = cookie(createSessionValue(USER.id, SECRET, 60, USER.session_version));
  const result = await auth.authenticateRequest({
    headers: { authorization: 'Bearer mtd_valid', cookie: validCookie },
  });
  assert.deepEqual(result, { user: USER, authType: 'token' });
  assert.deepEqual(calls, [['token', hashToken('mtd_valid')]]);
});

test('auth matrix: bearer scheme is case-insensitive', async () => {
  const { auth } = makeAuth();
  assert.deepEqual(await auth.authenticateRequest({
    headers: { authorization: 'bearer mtd_lowercase' },
  }), { user: USER, authType: 'token' });
});

test('auth matrix: invalid or empty bearer denies without cookie fallback', async () => {
  const { auth, calls } = makeAuth({ tokenUser: null });
  const validCookie = cookie(createSessionValue(USER.id, SECRET, 60, USER.session_version));
  for (const authorization of ['Bearer mtd_invalid', 'Bearer   ']) {
    assert.equal(await auth.authenticateRequest({
      headers: { authorization, cookie: validCookie },
    }), null);
  }
  assert.equal(calls.filter(([kind]) => kind === 'cookie').length, 0);
});

test('auth matrix: inactive or deleted bearer identity denies', async () => {
  for (const tokenUser of [{ ...USER, is_active: false }, { ...USER, deleted_at: 'now' }, null]) {
    const { auth } = makeAuth({ tokenUser });
    assert.equal(await auth.authenticateRequest({
      headers: { authorization: 'Bearer mtd_invalidated' },
    }), null);
  }
});

test('auth matrix: valid signed cookie allows the active matching session version', async () => {
  const { auth, calls } = makeAuth();
  const signed = cookie(createSessionValue(USER.id, SECRET, 60, USER.session_version));
  assert.deepEqual(await auth.authenticateRequest({ headers: { cookie: signed } }), {
    user: USER,
    authType: 'cookie',
  });
  assert.deepEqual(calls, [['cookie', USER.id]]);
});

test('auth matrix: signed cookie for an unknown user denies', async () => {
  const { auth } = makeAuth({ cookieUser: null });
  const signed = cookie(createSessionValue('missing-user', SECRET, 60, 2));
  assert.equal(await auth.authenticateRequest({ headers: { cookie: signed } }), null);
});

test('auth matrix: expired, tampered, stale, inactive, or deleted cookie denies', async () => {
  const cases = [
    { name: 'expired', value: createSessionValue(USER.id, SECRET, -1), user: USER },
    { name: 'tampered signature', value: 'e30.invalid', user: USER },
    { name: 'stale version', value: authValue(1), user: USER },
    { name: 'inactive user', value: authValue(2), user: { ...USER, is_active: false } },
    { name: 'deleted user', value: authValue(2), user: { ...USER, deleted_at: 'now' } },
  ];
  for (const item of cases) {
    const { auth } = makeAuth({ cookieUser: item.user });
    assert.equal(await auth.authenticateRequest({ headers: { cookie: cookie(item.value) } }), null, item.name);
  }
});

function authValue(version) {
  return createSessionValue(USER.id, SECRET, 60, version);
}
