'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

async function setupAdmin(srv) {
  const alice = createCookieClient(srv.baseUrl);
  const setup = await alice('POST', '/api/auth/setup', {
    username: 'alice', password: 'geheim', displayName: 'Alice',
  });
  assert.equal(setup.status, 201);
  assert.equal(setup.data.user.role, 'admin');
  return { alice, adminId: setup.data.user.id };
}

async function setupAdminAndMember(srv) {
  const { alice } = await setupAdmin(srv);
  const created = await alice('POST', '/api/admin/users', {
    username: 'matrix-bob', password: 'temporary123', displayName: 'Matrix Bob',
  });
  assert.equal(created.status, 201);
  const member = createCookieClient(srv.baseUrl);
  assert.equal((await member('POST', '/api/auth/login', {
    username: 'matrix-bob', password: 'temporary123',
  })).status, 200);
  assert.equal((await member('POST', '/api/auth/password', {
    oldPassword: 'temporary123', newPassword: 'matrix-bob-password',
  })).status, 200);
  return { admin: alice, member, memberId: created.data.user.id };
}

test('Admin: local user lifecycle, roles, sessions, tokens, deletion and audit', async () => {
  const srv = await startTestServer();
  try {
    const { alice, adminId } = await setupAdmin(srv);

    // Admin creates a member with a temporary password.
    const created = await alice('POST', '/api/admin/users', {
      username: 'bob', displayName: 'Bob', password: 'temp1234',
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.user.role, 'member');
    assert.equal(created.data.user.must_change_password, true);
    const bobId = created.data.user.id;

    const bob = createCookieClient(srv.baseUrl);
    const bobLogin = await bob('POST', '/api/auth/login', { username: 'bob', password: 'temp1234' });
    assert.equal(bobLogin.status, 200);
    assert.equal(bobLogin.data.user.must_change_password, true);

    // Temporary password must be changed before the rest of the API works.
    const blocked = await bob('GET', '/api/state');
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.code, 'PASSWORD_CHANGE_REQUIRED');

    const changed = await bob('POST', '/api/auth/password', {
      oldPassword: 'temp1234', newPassword: 'bobpass',
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.data.user.must_change_password, false);
    const afterChange = await bob('GET', '/api/state');
    assert.equal(afterChange.status, 200);

    // Member cannot use admin routes.
    const memberAdmin = await bob('GET', '/api/admin/users');
    assert.equal(memberAdmin.status, 403);
    assert.equal(memberAdmin.data.code, 'FORBIDDEN');

    // Admin can list and promote/demote.
    const listed = await alice('GET', '/api/admin/users');
    assert.equal(listed.status, 200);
    assert.equal(listed.data.users.length, 2);
    const promoted = await alice('PATCH', `/api/admin/users/${bobId}`, { role: 'admin' });
    assert.equal(promoted.status, 200);
    assert.equal(promoted.data.user.role, 'admin');
    assert.equal((await bob('GET', '/api/admin/users')).status, 200);
    const demoted = await alice('PATCH', `/api/admin/users/${bobId}`, { role: 'member' });
    assert.equal(demoted.status, 200);
    assert.equal(demoted.data.user.role, 'member');
    assert.equal((await bob('GET', '/api/admin/users')).status, 403);

    // Admin API is cookie-only, even for an admin bearer token.
    const adminToken = await alice('POST', '/api/auth/tokens', { label: 'admin-test' });
    const tokenAdmin = await fetch(srv.baseUrl + '/api/admin/users', {
      headers: { Authorization: `Bearer ${adminToken.data.token}` },
    });
    assert.equal(tokenAdmin.status, 403);
    assert.equal((await tokenAdmin.json()).code, 'FORBIDDEN');

    // Revoking sessions invalidates other devices immediately.
    const bobOther = createCookieClient(srv.baseUrl);
    assert.equal((await bobOther('POST', '/api/auth/login', { username: 'bob', password: 'bobpass' })).status, 200);
    const revokeSessions = await alice('POST', `/api/admin/users/${bobId}/sessions/revoke`);
    assert.equal(revokeSessions.status, 200);
    assert.equal((await bobOther('GET', '/api/state')).status, 401);

    // Revoking API tokens invalidates MCP access immediately.
    const bobTokenClient = createCookieClient(srv.baseUrl);
    assert.equal((await bobTokenClient('POST', '/api/auth/login', { username: 'bob', password: 'bobpass' })).status, 200);
    const bobToken = await bobTokenClient('POST', '/api/auth/tokens', { label: 'bob-test' });
    assert.equal(bobToken.status, 201);
    const bearerBefore = await fetch(srv.baseUrl + '/api/state', {
      headers: { Authorization: `Bearer ${bobToken.data.token}` },
    });
    assert.equal(bearerBefore.status, 200);
    const revokeTokens = await alice('POST', `/api/admin/users/${bobId}/tokens/revoke`);
    assert.equal(revokeTokens.status, 200);
    const bearerAfter = await fetch(srv.baseUrl + '/api/state', {
      headers: { Authorization: `Bearer ${bobToken.data.token}` },
    });
    assert.equal(bearerAfter.status, 401);

    // Password reset invalidates old sessions/tokens and forces a new password.
    const reset = await alice('POST', `/api/admin/users/${bobId}/password-reset`, { password: 'reset1234' });
    assert.equal(reset.status, 200);
    assert.equal((await bob('GET', '/api/state')).status, 401);
    const resetLogin = await createCookieClient(srv.baseUrl)('POST', '/api/auth/login', {
      username: 'bob', password: 'reset1234',
    });
    assert.equal(resetLogin.status, 200);
    assert.equal(resetLogin.data.user.must_change_password, true);

    // Deactivation blocks login and active sessions; reactivation restores login.
    const deactivated = await alice('PATCH', `/api/admin/users/${bobId}`, { isActive: false });
    assert.equal(deactivated.status, 200);
    assert.equal(deactivated.data.user.is_active, false);
    assert.equal((await bob('GET', '/api/state')).status, 401);
    assert.equal((await createCookieClient(srv.baseUrl)('POST', '/api/auth/login', {
      username: 'bob', password: 'reset1234',
    })).status, 401);
    const reactivated = await alice('PATCH', `/api/admin/users/${bobId}`, { isActive: true });
    assert.equal(reactivated.status, 200);
    assert.equal((await createCookieClient(srv.baseUrl)('POST', '/api/auth/login', {
      username: 'bob', password: 'reset1234',
    })).status, 200);

    // Bob creates a task; soft deletion preserves it.
    const bobFresh = createCookieClient(srv.baseUrl);
    assert.equal((await bobFresh('POST', '/api/auth/login', { username: 'bob', password: 'reset1234' })).status, 200);
    assert.equal((await bobFresh('POST', '/api/auth/password', {
      oldPassword: 'reset1234', newPassword: 'bobpass2',
    })).status, 200);
    const task = await bobFresh('POST', '/api/tasks', { title: 'Bob task' });
    assert.equal(task.status, 201);
    const deleteToken = await bobFresh('POST', '/api/auth/tokens', { label: 'deleted-user-token' });
    assert.equal(deleteToken.status, 201);
    const deleted = await alice('DELETE', `/api/admin/users/${bobId}`);
    assert.equal(deleted.status, 200);
    assert.equal((await alice('GET', '/api/admin/users')).data.users.some((u) => u.id === bobId), false);
    assert.equal((await createCookieClient(srv.baseUrl)('POST', '/api/auth/login', {
      username: 'bob', password: 'bobpass2',
    })).status, 401);
    const deletedBearer = await fetch(srv.baseUrl + '/api/state', {
      headers: { Authorization: `Bearer ${deleteToken.data.token}` },
    });
    assert.equal(deletedBearer.status, 401);
    assert.equal((await deletedBearer.json()).code, 'AUTH_REQUIRED');
    const remaining = await srv.db.query('SELECT COUNT(*)::int AS cnt FROM tasks WHERE user_id = $1', [bobId]);
    assert.equal(Number(remaining.rows[0].cnt), 1);

    // Self-protection and last-admin protection (repository-level, also used by the CLI).
    const selfDeactivate = await alice('PATCH', `/api/admin/users/${adminId}`, { isActive: false });
    assert.equal(selfDeactivate.status, 400);
    assert.equal(selfDeactivate.data.code, 'SELF_ACTION_FORBIDDEN');
    await assert.rejects(
      () => srv.store.setUserRole(adminId, 'member'),
      (err) => err.code === 'LAST_ADMIN'
    );
    await assert.rejects(
      () => srv.store.setUserActive(adminId, false),
      (err) => err.code === 'LAST_ADMIN'
    );

    // Administrative actions are audited.
    const audit = await alice('GET', '/api/admin/audit');
    assert.equal(audit.status, 200);
    const actions = new Set(audit.data.entries.map((e) => e.action));
    for (const action of ['user.create', 'user.role_change', 'user.sessions_revoke', 'user.tokens_revoke', 'user.password_reset', 'user.deactivate', 'user.delete']) {
      assert.equal(actions.has(action), true, `missing audit action ${action}`);
    }
  } finally {
    await srv.close();
  }
});

test('Authorization matrix: non-admin cannot create administrator-managed users', async () => {
  const srv = await startTestServer();
  try {
    const { member, memberId } = await setupAdminAndMember(srv);
    const deniedUser = await member('POST', '/api/admin/users', {
      username: 'matrix-intruder', password: 'another123', displayName: 'Intruder',
    });
    assert.equal(deniedUser.status, 403);
    assert.equal(deniedUser.data.code, 'FORBIDDEN');
    assert.equal((await srv.db.query('SELECT id FROM users WHERE username = $1', ['matrix-intruder'])).rows.length, 0);
    const audit = await srv.db.query(
      'SELECT COUNT(*)::int AS count FROM audit_log WHERE action = $1 AND actor_user_id = $2',
      ['user.create', memberId],
    );
    assert.equal(audit.rows[0].count, 0);
  } finally {
    await srv.close();
  }
});

test('Authorization matrix: admin role does not grant another user task access', async () => {
  const srv = await startTestServer();
  try {
    const { admin, member } = await setupAdminAndMember(srv);
    const task = await member('POST', '/api/tasks', { title: 'Private member task' });
    assert.equal(task.status, 201);
    const adminState = await admin('GET', '/api/state');
    assert.equal(adminState.data.tasks.some((item) => item.id === task.data.id), false);
    const read = await admin('GET', `/api/tasks/${task.data.id}`);
    assert.equal(read.status, 404);
    assert.equal(read.data.code, 'NOT_FOUND');
    const write = await admin('PATCH', `/api/tasks/${task.data.id}`, { title: 'Unauthorized edit' });
    assert.equal(write.status, 404);
    assert.equal(write.data.code, 'NOT_FOUND');
    const stored = await srv.db.query('SELECT title FROM tasks WHERE id = $1', [task.data.id]);
    assert.equal(stored.rows[0].title, 'Private member task');
  } finally {
    await srv.close();
  }
});

test('Admin: password change revokes other sessions but keeps the current one', async () => {
  const srv = await startTestServer();
  try {
    const { alice } = await setupAdmin(srv);
    const other = createCookieClient(srv.baseUrl);
    assert.equal((await other('POST', '/api/auth/login', { username: 'alice', password: 'geheim' })).status, 200);

    const changed = await alice('POST', '/api/auth/password', {
      oldPassword: 'geheim', newPassword: 'neu1234',
    });
    assert.equal(changed.status, 200);
    assert.equal((await alice('GET', '/api/state')).status, 200);
    assert.equal((await other('GET', '/api/state')).status, 401);

    // Logout-all revokes even the current cookie.
    assert.equal((await alice('POST', '/api/auth/logout-all')).status, 200);
    assert.equal((await alice('GET', '/api/state')).status, 401);
  } finally {
    await srv.close();
  }
});
