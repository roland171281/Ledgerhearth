'use strict';

/** PostgreSQL races between account removal and project owner membership. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');
const { createProjectOwnerRemediation } = require('../scripts/project-owner-remediation');
const { createAuthManager } = require('../server/auth');

const connectionString = process.env.AUTHORIZATION_DATABASE_URL;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function waitForLockWait(db, applicationName, expected) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const result = await db.query(
      "SELECT COUNT(*)::int AS waiting FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'",
      [applicationName]
    );
    if (Number(result.rows[0].waiting) >= expected) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('Account owner operation did not wait for the project lock');
}

async function queueUnderProjectLock(db, projectId, appName, operations) {
  const release = deferred();
  const ready = deferred();
  const holder = db.transaction(async (tx) => {
    await tx.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
    ready.resolve();
    await release.promise;
  });
  holder.catch(ready.reject);
  await ready.promise;
  const queued = [];
  try {
    for (const operation of operations) {
      queued.push(operation());
      await waitForLockWait(db, appName, queued.length);
    }
  } finally {
    release.resolve();
    await holder.catch(() => {});
    await Promise.allSettled(queued);
  }
  return Promise.allSettled(queued);
}

async function queueUnderMembershipLock(db, userId, appName, operations) {
  const release = deferred();
  const ready = deferred();
  const holder = db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`project-membership:${userId}`]);
    ready.resolve();
    await release.promise;
  });
  holder.catch(ready.reject);
  await ready.promise;
  const queued = [];
  try {
    for (const operation of operations) {
      queued.push(operation());
      await waitForLockWait(db, appName, queued.length);
    }
  } finally {
    release.resolve();
    await holder.catch(() => {});
    await Promise.allSettled(queued);
  }
  return Promise.allSettled(queued);
}

async function assertProjectCreationOwnerRace(store, db, user, appName, createFirst) {
  const create = () => store.createProject(user.id, { name: `Creation race ${user.username}` });
  const deactivate = () => store.setUserActive(user.id, false);
  const operations = createFirst ? [create, deactivate] : [deactivate, create];
  const results = await queueUnderMembershipLock(db, user.id, appName, operations);
  const creation = results[createFirst ? 0 : 1];
  const accountChange = results[createFirst ? 1 : 0];
  assert.equal(creation.status, createFirst ? 'fulfilled' : 'rejected');
  assert.equal(accountChange.status, createFirst ? 'rejected' : 'fulfilled');
  if (createFirst) assert.equal(accountChange.reason.code, 'PROJECT_LAST_OWNER');
  else assert.equal(creation.reason.code, 'USER_INACTIVE');
  assert.equal((await store.getUserById(user.id)).is_active, createFirst);
  return creation.status === 'fulfilled' ? creation.value.id : null;
}

async function sharedOwnerProject(store, owner, member, suffix) {
  const project = await store.createProject(owner.id, { name: `Account owner race ${suffix}` });
  await store.addMember(owner.id, project.id, { username: member.username, role: 'owner' });
  return project;
}

async function assertAccountOwnerRace(store, db, project, owner, member, appName, accountChange, accountFirst) {
  const deactivateOrDelete = () => accountChange(member.id);
  const removeOwner = () => store.removeMember(member.id, project.id, owner.id);
  const operations = accountFirst ? [deactivateOrDelete, removeOwner] : [removeOwner, deactivateOrDelete];
  const results = await queueUnderProjectLock(db, project.id, appName, operations);
  const changeResult = results[accountFirst ? 0 : 1];
  const removeResult = results[accountFirst ? 1 : 0];
  assert.equal(changeResult.status, accountFirst ? 'fulfilled' : 'rejected');
  assert.equal(removeResult.status, accountFirst ? 'rejected' : 'fulfilled');
  const denied = accountFirst ? removeResult : changeResult;
  assert.equal(denied.reason.code, accountFirst ? 'USER_INACTIVE' : 'PROJECT_LAST_OWNER');
  assert.equal(await activeOwnerCount(db, project.id), 1);
}

async function assertOwnerGrantRace(store, db, project, owner, member, appName, accountChange, accountFirst) {
  const grant = () => store.addMember(owner.id, project.id, { username: member.username, role: 'owner' });
  const change = () => accountChange(member.id);
  const results = await queueUnderMembershipLock(db, member.id, appName, accountFirst ? [change, grant] : [grant, change]);
  const grantResult = results[accountFirst ? 1 : 0];
  const changeResult = results[accountFirst ? 0 : 1];
  assert.equal(changeResult.status, 'fulfilled');
  assert.equal(grantResult.status, accountFirst ? 'rejected' : 'fulfilled');
  if (accountFirst) assert.equal(grantResult.reason.code, 'NOT_FOUND');
  assert.equal(await activeOwnerCount(db, project.id), 1);
}

async function activeOwnerCount(db, projectId) {
  const result = await db.query(
    `SELECT COUNT(*)::int AS owners FROM project_members pm JOIN users u ON u.id = pm.user_id
     WHERE pm.project_id = $1 AND pm.role = 'owner' AND u.is_active = TRUE AND u.deleted_at IS NULL`,
    [projectId]
  );
  return Number(result.rows[0].owners);
}

async function assertOwnerRemediationRace(store, db, project, candidate, appName, repairFirst) {
  const remediation = createProjectOwnerRemediation({ db });
  const repair = () => remediation.assignProjectOwner({
    projectId: project.id, userId: candidate.id, operator: 'release-operator', changeReference: 'REL-2026-44',
  });
  const deactivate = () => store.setUserActive(candidate.id, false);
  const results = await queueUnderMembershipLock(
    db, candidate.id, appName, repairFirst ? [repair, deactivate] : [deactivate, repair]
  );
  const repairResult = results[repairFirst ? 0 : 1];
  const accountResult = results[repairFirst ? 1 : 0];
  assert.equal(repairResult.status, repairFirst ? 'fulfilled' : 'rejected');
  assert.equal(accountResult.status, repairFirst ? 'rejected' : 'fulfilled');
  assert.equal(repairFirst ? accountResult.reason.code : repairResult.reason.code,
    repairFirst ? 'PROJECT_LAST_OWNER' : 'ACTIVE_USER_REQUIRED');
  assert.equal(await activeOwnerCount(db, project.id), repairFirst ? 1 : 0);
  const audit = await db.query(
    "SELECT COUNT(*)::int AS count FROM audit_log WHERE action = 'project.owner.remediation' AND target_user_id = $1",
    [candidate.id]
  );
  assert.equal(Number(audit.rows[0].count), repairFirst ? 1 : 0);
}

test('PostgreSQL serializes account deactivation and deletion against project owner removal', {
  skip: !connectionString && process.env.CI !== 'true',
}, async () => {
  assert.ok(connectionString, 'AUTHORIZATION_DATABASE_URL must be set in CI');
  const appName = `ledger-account-owner-${process.pid}`;
  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.set('application_name', appName);
  const db = createDatabase({ databaseUrl: databaseUrl.toString() });
  const store = createStore(db);
  const suffix = `${process.pid}-${Date.now()}`;
  const users = [];
  const projects = [];
  try {
    await db.initSchema();
    assert.equal(db.getMode(), 'pg', 'account owner races require PostgreSQL');
    const owner = await store.createUser({ username: `acct-owner-${suffix}`, password: 'StrongPass!234' });
    const member = await store.createUser({ username: `acct-member-${suffix}`, password: 'StrongPass!234' });
    const deleteFirst = await store.createUser({ username: `acct-delete-a-${suffix}`, password: 'StrongPass!234' });
    const deleteLast = await store.createUser({ username: `acct-delete-b-${suffix}`, password: 'StrongPass!234' });
    const grantMember = await store.createUser({ username: `acct-grant-${suffix}`, password: 'StrongPass!234' });
    const createFirst = await store.createUser({ username: `acct-create-a-${suffix}`, password: 'StrongPass!234' });
    const deactivateFirst = await store.createUser({ username: `acct-create-b-${suffix}`, password: 'StrongPass!234' });
    users.push(owner.id, member.id, deleteFirst.id, deleteLast.id, grantMember.id, createFirst.id, deactivateFirst.id);
    const deactivateProject = await sharedOwnerProject(store, owner, member, `${suffix}-deactivate`);
    const deleteFirstProject = await sharedOwnerProject(store, owner, deleteFirst, `${suffix}-delete-first`);
    const deleteLastProject = await sharedOwnerProject(store, owner, deleteLast, `${suffix}-delete-last`);
    const grantProject = await store.createProject(owner.id, { name: `Account owner grant ${suffix}` });
    projects.push(deactivateProject.id, deleteFirstProject.id, deleteLastProject.id, grantProject.id);

    await assertAccountOwnerRace(store, db, deactivateProject, owner, member, appName,
      (id) => store.setUserActive(id, false), true);
    await store.setUserActive(member.id, true);
    await assertAccountOwnerRace(store, db, deactivateProject, owner, member, appName,
      (id) => store.setUserActive(id, false), false);
    await assertAccountOwnerRace(store, db, deleteFirstProject, owner, deleteFirst, appName,
      (id) => store.softDeleteUser(id), true);
    await assertAccountOwnerRace(store, db, deleteLastProject, owner, deleteLast, appName,
      (id) => store.softDeleteUser(id), false);
    await assertOwnerGrantRace(store, db, grantProject, owner, grantMember, appName,
      (id) => store.setUserActive(id, false), true);
    await store.setUserActive(grantMember.id, true);
    await assertOwnerGrantRace(store, db, grantProject, owner, grantMember, appName,
      (id) => store.setUserActive(id, false), false);
    const createdProjectId = await assertProjectCreationOwnerRace(store, db, createFirst, appName, true);
    if (createdProjectId) projects.push(createdProjectId);
    assert.equal(await assertProjectCreationOwnerRace(store, db, deactivateFirst, appName, false), null);
    const ownerlessProject = await store.createProject(owner.id, { name: `Ownerless editor ${suffix}` });
    const orphanEditor = await store.createUser({ username: `acct-orphan-editor-${suffix}`, password: 'StrongPass!234' });
    users.push(orphanEditor.id);
    projects.push(ownerlessProject.id);
    await store.addMember(owner.id, ownerlessProject.id, { username: orphanEditor.username, role: 'editor' });
    await db.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [ownerlessProject.id, owner.id]);
    assert.equal((await store.setUserActive(orphanEditor.id, false)).is_active, false);
  } finally {
    if (projects.length) await db.query('DELETE FROM projects WHERE id = ANY($1::text[])', [projects]);
    if (users.length) await db.query('DELETE FROM users WHERE id = ANY($1::text[])', [users]);
    await db.close();
  }
});

test('PostgreSQL serializes API token creation with account deactivation in both orders', {
  skip: !connectionString && process.env.CI !== 'true',
}, async () => {
  assert.ok(connectionString, 'AUTHORIZATION_DATABASE_URL must be set in CI');
  const appName = `ledger-token-deactivation-${process.pid}`;
  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.set('application_name', appName);
  const db = createDatabase({ databaseUrl: databaseUrl.toString() });
  const store = createStore(db);
  const suffix = `${process.pid}-${Date.now()}`;
  const users = [];
  try {
    await db.initSchema();
    assert.equal(db.getMode(), 'pg', 'token deactivation races require PostgreSQL');
    for (const tokenFirst of [true, false]) {
      const user = await store.createUser({ username: `token-race-${tokenFirst}-${suffix}`, password: 'StrongPass!234' });
      users.push(user.id);
      const operations = tokenFirst
        ? [() => store.createApiToken(user.id, 'race'), () => store.setUserActive(user.id, false)]
        : [() => store.setUserActive(user.id, false), () => store.createApiToken(user.id, 'race')];
      const results = await queueUnderMembershipLock(db, user.id, appName, operations);
      const tokenResult = results[tokenFirst ? 0 : 1];
      const deactivateResult = results[tokenFirst ? 1 : 0];
      assert.equal(deactivateResult.status, 'fulfilled');
      assert.equal(tokenResult.status, tokenFirst ? 'fulfilled' : 'rejected');
      if (!tokenFirst) assert.equal(tokenResult.reason.code, 'USER_INACTIVE');
      assert.equal(Number((await db.query('SELECT COUNT(*)::int AS count FROM api_tokens WHERE user_id = $1', [user.id])).rows[0].count), 0);
      await store.setUserActive(user.id, true);
      if (tokenFirst) assert.equal(await store.getUserByTokenHash(require('../server/auth').hashToken(tokenResult.value.token)), null);
    }
  } finally {
    if (users.length) await db.query('DELETE FROM users WHERE id = ANY($1::text[])', [users]);
    await db.close();
  }
});

test('PostgreSQL serializes API token creation with password and token revocation', {
  skip: !connectionString && process.env.CI !== 'true',
}, async () => {
  assert.ok(connectionString, 'AUTHORIZATION_DATABASE_URL must be set in CI');
  const appName = `ledger-token-revoke-${process.pid}`;
  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.set('application_name', appName);
  const db = createDatabase({ databaseUrl: databaseUrl.toString() });
  const store = createStore(db);
  const suffix = `${process.pid}-${Date.now()}`;
  const users = [];
  try {
    await db.initSchema();
    assert.equal(db.getMode(), 'pg', 'token revocation races require PostgreSQL');
    for (const revocation of ['password-reset', 'token-revoke']) {
      for (const tokenFirst of [true, false]) {
        const user = await store.createUser({ username: `token-${revocation}-${tokenFirst}-${suffix}`, password: 'StrongPass!234' });
        users.push(user.id);
        const originalToken = await store.createApiToken(user.id, 'request-auth');
        const session = await createAuthManager(store).authenticateRequest({
          headers: { authorization: `Bearer ${originalToken.token}` },
        });
        assert.ok(session?.tokenId);
        const create = () => store.createApiToken(user.id, 'race', session.user.session_version, session.tokenId);
        const revoke = () => revocation === 'password-reset'
          ? store.resetUserPassword(user.id, 'NewPass!234') : store.revokeUserTokens(user.id);
        const results = await queueUnderMembershipLock(db, user.id, appName, tokenFirst ? [create, revoke] : [revoke, create]);
        const tokenResult = results[tokenFirst ? 0 : 1];
        assert.equal(results[tokenFirst ? 1 : 0].status, 'fulfilled');
        assert.equal(tokenResult.status, tokenFirst ? 'fulfilled' : 'rejected');
        if (tokenResult.status === 'rejected') assert.equal(tokenResult.reason.code, 'AUTH_REQUIRED');
        assert.equal(Number((await db.query('SELECT COUNT(*)::int AS count FROM api_tokens WHERE user_id = $1', [user.id])).rows[0].count), 0);
      }
    }
  } finally {
    if (users.length) await db.query('DELETE FROM users WHERE id = ANY($1::text[])', [users]);
    await db.close();
  }
});

test('PostgreSQL serializes owner remediation with target deactivation in both orders', {
  skip: !connectionString && process.env.CI !== 'true',
}, async () => {
  assert.ok(connectionString, 'AUTHORIZATION_DATABASE_URL must be set in CI');
  const appName = `ledger-owner-remediation-${process.pid}`;
  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.set('application_name', appName);
  const db = createDatabase({ databaseUrl: databaseUrl.toString() });
  const store = createStore(db);
  const suffix = `${process.pid}-${Date.now()}`;
  const projects = [];
  const users = [];
  try {
    await db.initSchema();
    assert.equal(db.getMode(), 'pg', 'owner remediation races require PostgreSQL');
    for (const repairFirst of [true, false]) {
      const owner = await store.createUser({ username: `repair-old-${repairFirst}-${suffix}`, password: 'StrongPass!234' });
      const candidate = await store.createUser({ username: `repair-new-${repairFirst}-${suffix}`, password: 'StrongPass!234' });
      const project = await store.createProject(owner.id, { name: `Owner repair ${repairFirst} ${suffix}` });
      await db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [owner.id]);
      projects.push(project.id);
      users.push(owner.id, candidate.id);
      await assertOwnerRemediationRace(store, db, project, candidate, appName, repairFirst);
    }
  } finally {
    if (users.length) await db.query("DELETE FROM audit_log WHERE action = 'project.owner.remediation' AND target_user_id = ANY($1::text[])", [users]);
    if (projects.length) await db.query('DELETE FROM projects WHERE id = ANY($1::text[])', [projects]);
    if (users.length) await db.query('DELETE FROM users WHERE id = ANY($1::text[])', [users]);
    await db.close();
  }
});
