'use strict';

/** Local account and token policy regression coverage. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/test-server');
const { createAuthManager } = require('../server/auth');

test('user account policy rejects token creation from stale or inactive sessions', async () => {
  const srv = await startTestServer();
  try {
    const user = await srv.store.createUser({ username: 'token-policy-user', password: 'secret' });
    const oldVersion = (await srv.store.getUserById(user.id)).session_version;
    const requestToken = await srv.store.createApiToken(user.id, 'request-token');
    const requestSession = await createAuthManager(srv.store).authenticateRequest({
      headers: { authorization: `Bearer ${requestToken.token}` },
    });
    assert.ok(requestSession.tokenId);
    const nestedResponse = await fetch(`${srv.baseUrl}/api/auth/tokens`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${requestToken.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'nested-http-token' }),
    });
    assert.equal(nestedResponse.status, 201);
    await srv.store.createApiToken(user.id, 'nested-token', oldVersion, requestSession.tokenId);
    await srv.store.revokeUserTokens(user.id);
    await assert.rejects(
      srv.store.createApiToken(user.id, 'revoked-request', oldVersion, requestSession.tokenId),
      { code: 'AUTH_REQUIRED' }
    );

    await srv.store.resetUserPassword(user.id, 'new-secret');
    await assert.rejects(srv.store.createApiToken(user.id, 'stale-session', oldVersion), { code: 'AUTH_REQUIRED' });

    const currentVersion = (await srv.store.getUserById(user.id)).session_version;
    await srv.store.setUserActive(user.id, false);
    await assert.rejects(srv.store.changeUserPassword(user.id, 'new-secret', 'another-secret'), { code: 'USER_INACTIVE' });
    await assert.rejects(srv.store.createApiToken(user.id, 'inactive-account', currentVersion), { code: 'USER_INACTIVE' });
    assert.deepEqual((await srv.db.query('SELECT id FROM api_tokens WHERE user_id = $1', [user.id])).rows, []);
  } finally {
    await srv.close();
  }
});
