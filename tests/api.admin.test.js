'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient, createLoggedInClient } = require('./helpers/test-server');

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

test('Authorization matrix: deactivation permanently revokes bearer tokens across reactivation', async () => {
  const srv = await startTestServer();
  try {
    const { alice } = await setupAdmin(srv);
    const user = await srv.store.createUser({ username: 'reactivated-user', password: 'secret' });
    const login = createCookieClient(srv.baseUrl);
    assert.equal((await login('POST', '/api/auth/login', { username: 'reactivated-user', password: 'secret' })).status, 200);
    const token = await login('POST', '/api/auth/tokens', { label: 'before-deactivation' });
    assert.equal(token.status, 201);
    const bearer = { Authorization: `Bearer ${token.data.token}` };
    assert.equal((await fetch(`${srv.baseUrl}/api/state`, { headers: bearer })).status, 200);

    assert.equal((await alice('PATCH', `/api/admin/users/${user.id}`, { isActive: false })).status, 200);
    assert.equal((await fetch(`${srv.baseUrl}/api/state`, { headers: bearer })).status, 401);
    assert.equal((await alice('PATCH', `/api/admin/users/${user.id}`, { isActive: true })).status, 200);
    assert.equal((await fetch(`${srv.baseUrl}/api/state`, { headers: bearer })).status, 401);
    const persistedTokens = await srv.db.query('SELECT id FROM api_tokens WHERE user_id = $1', [user.id]);
    assert.deepEqual(persistedTokens.rows, []);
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
    const deniedReset = await member('POST', `/api/admin/users/${memberId}/password-reset`, { password: 'attacker-reset' });
    assert.equal(deniedReset.status, 403);
    assert.equal(deniedReset.data.code, 'FORBIDDEN');
    assert.equal((await createCookieClient(srv.baseUrl)('POST', '/api/auth/login', {
      username: 'matrix-bob', password: 'matrix-bob-password',
    })).status, 200);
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

test('Authorization matrix: admin role does not grant another user project access', async () => {
  const srv = await startTestServer();
  try {
    const { admin, member } = await setupAdminAndMember(srv);
    const project = await member('POST', '/api/projects', { name: 'Private member project' });
    assert.equal(project.status, 201);
    const adminState = await admin('GET', '/api/state');
    assert.equal(adminState.data.projects.some((item) => item.id === project.data.id), false);
    const read = await admin('GET', `/api/projects/${project.data.id}`);
    assert.equal(read.status, 404);
    assert.equal(read.data.code, 'NOT_FOUND');
    const write = await admin('PATCH', `/api/projects/${project.data.id}`, { description: 'Unauthorized' });
    assert.equal(write.status, 404);
    assert.equal(write.data.code, 'NOT_FOUND');
    const stored = await srv.db.query('SELECT description FROM projects WHERE id = $1', [project.data.id]);
    assert.equal(stored.rows[0].description, '');
  } finally {
    await srv.close();
  }
});

test('Authorization matrix: admin cannot read or mutate another user work logs and day extras', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const admin = createCookieClient(srv.baseUrl);
  assert.equal((await admin('POST', '/api/auth/setup', { username: 'admin', password: 'secret' })).status, 201);
  const owner = (await createLoggedInClient(srv, { username: 'owner', password: 'secret' })).client;
  const ownerId = (await srv.store.getUserByUsername('owner')).id;
  const task = (await owner('POST', '/api/tasks', { title: 'Private work log task' })).data;
  const date = '2026-12-28';
  assert.equal((await owner('PUT', `/api/tasks/${task.id}/work/${date}`, { hours: 2.5 })).status, 200);
  const extra = await owner('POST', `/api/days/${date}/extras`, { title: 'Private admin boundary', hours: 1.5 });
  assert.equal(extra.status, 201);
  const ownerState = await owner('GET', '/api/state');
  const ownerTask = ownerState.data.tasks.find((item) => item.id === task.id);
  assert.ok(ownerTask);
  assert.equal(ownerTask.workHours[date], 2.5);
  assert.equal(ownerState.data.days[date].extras.some((item) => item.id === extra.data.id), true);
  const adminState = await admin('GET', '/api/state');
  assert.equal(adminState.data.tasks.some((item) => item.id === task.id), false);
  assert.equal(adminState.data.days[date]?.extras?.some((item) => item.title === task.title) || false, false);
  assert.equal(adminState.data.days[date]?.extras?.some((item) => item.id === extra.data.id) || false, false);
  for (const result of [
    await admin('PUT', `/api/tasks/${task.id}/work/${date}`, { hours: 9 }),
    await admin('DELETE', `/api/tasks/${task.id}/work/${date}`),
    await admin('PATCH', `/api/extras/${extra.data.id}`, { title: 'Unauthorized' }),
  ]) {
    assert.equal(result.status, 404);
    assert.equal(result.data.code, 'NOT_FOUND');
  }
  const workLog = await srv.db.query('SELECT hours FROM work_logs WHERE user_id = $1 AND task_id = $2', [ownerId, task.id]);
  assert.deepEqual(workLog.rows.map((row) => Number(row.hours)), [2.5]);
  const persistedExtra = await srv.db.query('SELECT title, hours FROM day_extras WHERE id = $1', [extra.data.id]);
  assert.deepEqual(persistedExtra.rows.map((row) => ({ title: row.title, hours: Number(row.hours) })), [
    { title: 'Private admin boundary', hours: 1.5 },
  ]);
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

test('admin account removal denies deactivating or deleting a last active project owner', async () => {
  const f = await setupOwnerRemovalFixture();
  try {
    const deactivate = await f.admin('PATCH', `/api/admin/users/${f.owner.id}`, { isActive: false });
    assert.equal(deactivate.status, 409);
    assert.equal(deactivate.data.code, 'PROJECT_LAST_OWNER');
    const remove = await f.admin('DELETE', `/api/admin/users/${f.owner.id}`);
    assert.equal(remove.status, 409);
    assert.equal(remove.data.code, 'PROJECT_LAST_OWNER');
    const owner = await f.store.getUserById(f.owner.id);
    assert.equal(owner.is_active, true);
    assert.equal(owner.deleted_at, null);
  } finally { await f.srv.close(); }
});

test('admin account removal succeeds after another active project owner is assigned', async () => {
  const f = await setupOwnerRemovalFixture();
  try {
    await f.store.addMember(f.owner.id, f.project.id, { username: 'admin', role: 'owner' });
    assert.equal((await f.admin('PATCH', `/api/admin/users/${f.owner.id}`, { isActive: false })).data.code, 'PROJECT_LAST_OWNER');
    await f.store.addMember(f.owner.id, f.secondProject.id, { username: 'admin', role: 'owner' });
    assert.equal((await f.admin('PATCH', `/api/admin/users/${f.owner.id}`, { isActive: false })).status, 200);
    assert.equal((await f.admin('PATCH', `/api/admin/users/${f.owner.id}`, { isActive: true })).status, 200);
    assert.equal((await f.admin('DELETE', `/api/admin/users/${f.owner.id}`)).status, 200);
  } finally { await f.srv.close(); }
});

test('Projects sharing: inactive users cannot be promoted to project owners', async () => {
  const srv = await startTestServer();
  try {
    const owner = createCookieClient(srv.baseUrl);
    await owner('POST', '/api/auth/setup', { username: 'owner', password: 'geheim' });
    const member = await srv.store.createUser({ username: 'inactive-member', password: 'geheim' });
    const project = (await owner('POST', '/api/projects', { name: 'Owner eligibility' })).data;
    assert.equal((await owner('POST', `/api/projects/${project.id}/members`, {
      username: member.username, role: 'editor',
    })).status, 201);
    await srv.store.setUserActive(member.id, false);

    const promotion = await owner('PATCH', `/api/projects/${project.id}/members/${member.id}`, { role: 'owner' });
    assert.equal(promotion.status, 409);
    assert.equal(promotion.data.code, 'USER_INACTIVE');
    const members = (await owner('GET', `/api/projects/${project.id}/members`)).data.members;
    assert.equal(members.find((item) => item.id === member.id).role, 'editor');
    assert.equal((await owner('DELETE', `/api/projects/${project.id}/members/${member.id}`)).status, 200);
    assert.equal((await owner('PATCH', `/api/projects/${project.id}/members/${member.id}`, { role: 'owner' })).status, 404);
    assert.equal((await owner('PATCH', `/api/projects/${project.id}/members/missing-user`, { role: 'owner' })).status, 404);
  } finally { await srv.close(); }
});

async function setupOwnerRemovalFixture() {
  const srv = await startTestServer();
  const admin = createCookieClient(srv.baseUrl);
  await admin('POST', '/api/auth/setup', { username: 'admin', password: 'secret1' });
  const owner = await srv.store.createUser({ username: 'owner', password: 'secret1' });
  const project = await srv.store.createProject(owner.id, { name: 'Owner-protected project' });
  const secondProject = await srv.store.createProject(owner.id, { name: 'Second owner-protected project' });
  return { srv, store: srv.store, admin, owner, project, secondProject };
}
