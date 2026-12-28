'use strict';

/** Real PostgreSQL concurrency checks for project membership ownership. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');
const {
  assertDayExtraRevocationOrder,
  assertChildRevocationOrder,
  assertProjectCommentMutationRevocationOrders,
  assertProjectPageMutationRevocationOrders,
  assertWorkLogDeleteRevocationOrders,
  assertShareCandidateRevocationOrder,
  assertTaskHistoryRevocationOrder,
} = require('./helpers/authorization-postgres-project-races');
const attachmentRaces = require('./helpers/authorization-postgres-attachment-races');
const resourceRaces = require('./helpers/authorization-postgres-resource-races');

const connectionString = process.env.AUTHORIZATION_DATABASE_URL;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function waitForLockWait(db, applicationName, expectedWaiters = 1) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const result = await db.query(
      "SELECT COUNT(*)::int AS waiting FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'",
      [applicationName]
    );
    if (Number(result.rows[0].waiting) >= expectedWaiters) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('The queued operation never waited for the held database row lock');
}

async function queueUnderProjectLock(db, projectId, applicationName, operations) {
  const releaseLock = deferred();
  const lockEntered = deferred();
  const holder = db.transaction(async (tx) => {
    await tx.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
    lockEntered.resolve();
    await releaseLock.promise;
  });
  holder.catch(lockEntered.reject);
  await lockEntered.promise;
  const queued = [];
  try {
    for (const operation of operations) {
      queued.push(operation());
      await waitForLockWait(db, applicationName, queued.length);
    }
  } finally {
    releaseLock.resolve();
    await holder.catch(() => {});
    await Promise.allSettled(queued);
  }
  return Promise.allSettled(queued);
}

async function queueUnderProjectLocks(db, projectIds, applicationName, operations) {
  const releaseLock = deferred();
  const lockEntered = deferred();
  const orderedProjectIds = [...projectIds].sort();
  const holder = db.transaction(async (tx) => {
    for (const projectId of orderedProjectIds) {
      await tx.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
    }
    lockEntered.resolve();
    await releaseLock.promise;
  });
  holder.catch(lockEntered.reject);
  await lockEntered.promise;
  const queued = [];
  try {
    for (const operation of operations) {
      queued.push(operation());
      await waitForLockWait(db, applicationName, queued.length);
    }
  } finally {
    releaseLock.resolve();
    await holder.catch(() => {});
    await Promise.allSettled(queued);
  }
  return Promise.allSettled(queued);
}

async function queueUnderTaskLifecycleLock(db, taskId, applicationName, operations) {
  await db.query('INSERT INTO task_lifecycle_locks (task_id) VALUES ($1) ON CONFLICT DO NOTHING', [taskId]);
  const releaseLock = deferred();
  const lockEntered = deferred();
  const holder = db.transaction(async (tx) => {
    await tx.query('INSERT INTO task_lifecycle_locks (task_id) VALUES ($1) ON CONFLICT DO NOTHING', [taskId]);
    await tx.query('SELECT task_id FROM task_lifecycle_locks WHERE task_id = $1 FOR UPDATE', [taskId]);
    lockEntered.resolve();
    await releaseLock.promise;
  });
  holder.catch(lockEntered.reject);
  await lockEntered.promise;
  const queued = [];
  try {
    for (const operation of operations) {
      queued.push(operation());
      await waitForLockWait(db, applicationName, queued.length);
    }
  } finally {
    releaseLock.resolve();
    await holder.catch(() => {});
    await Promise.allSettled(queued);
  }
  return Promise.allSettled(queued);
}

async function assertWorkLogDeleteOrder(store, db, project, ownerId, workerId, applicationName, writeFirst) {
  const task = await store.createTask(ownerId, { title: 'Work-log race', projectId: project.id });
  const date = writeFirst ? '2026-12-24' : '2026-12-25';
  const write = () => store.setWorkLog(workerId, task.id, date, 1.25, 'race-test');
  const remove = () => store.deleteTask(ownerId, task.id, 'race-test');
  const operations = writeFirst ? [write, remove] : [remove, write];
  const result = await queueUnderTaskLifecycleLock(db, task.id, applicationName, operations);
  assert.equal(result.every((item) => item.status === 'fulfilled'), true);
  assert.equal(result[writeFirst ? 0 : 1].value?.taskId || null, writeFirst ? task.id : null);
  assert.equal(result[writeFirst ? 1 : 0].value, true);
  const logs = await db.query('SELECT user_id, hours FROM work_logs WHERE task_id = $1', [task.id]);
  assert.equal(logs.rows.length, writeFirst ? 1 : 0);
}

async function assertProjectRevocationOrder(store, db, project, ownerId, workerId, applicationName, writeFirst) {
  const task = await store.createTask(ownerId, { title: 'Membership work-log race', projectId: project.id });
  const date = writeFirst ? '2026-12-26' : '2026-12-27';
  const write = () => store.setWorkLog(workerId, task.id, date, 1.5, 'race-test');
  const remove = () => store.removeMember(ownerId, project.id, workerId);
  const operations = writeFirst ? [write, remove] : [remove, write];
  const results = await queueUnderProjectLock(db, project.id, applicationName, operations);

  assert.equal(results.every((result) => result.status === 'fulfilled'), true);
  assert.equal(results[writeFirst ? 0 : 1].value?.taskId || null, writeFirst ? task.id : null);
  assert.equal(results[writeFirst ? 1 : 0].value, true);
  const logs = await db.query('SELECT user_id, hours FROM work_logs WHERE task_id = $1', [task.id]);
  assert.equal(logs.rows.length, writeFirst ? 1 : 0);
}

async function assertProjectCommentRevocationOrder(store, db, project, owner, worker, applicationName, writeFirst) {
  const write = () => store.addProjectComment(worker.id, project.id, { text: 'project race comment' });
  const remove = () => store.removeMember(owner.id, project.id, worker.id);
  const operations = writeFirst ? [write, remove] : [remove, write];
  const results = await queueUnderProjectLock(db, project.id, applicationName, operations);

  assert.equal(results.every((result) => result.status === 'fulfilled'), true);
  assert.equal(results[writeFirst ? 0 : 1].value !== null, writeFirst);
  assert.equal(results[writeFirst ? 1 : 0].value, true);
  const rows = await db.query(
    'SELECT id FROM project_comments WHERE project_id = $1 AND user_id = $2', [project.id, worker.id]
  );
  assert.equal(rows.rows.length, writeFirst ? 1 : 0);
}

async function assertProjectEditorWriteRevocationOrder(store, db, project, owner, worker, appName, kind, writeFirst) {
  const previousDescription = kind === 'description'
    ? (await db.query('SELECT description FROM projects WHERE id = $1', [project.id])).rows[0].description
    : null;
  const write = kind === 'page'
    ? () => store.createProjectPage(worker.id, project.id, { title: 'Editor race page' })
    : () => store.updateProject(worker.id, project.id, { description: 'Editor race description' });
  const remove = () => store.removeMember(owner.id, project.id, worker.id);
  const results = await queueUnderProjectLock(db, project.id, appName, writeFirst ? [write, remove] : [remove, write]);

  const writeResult = results[writeFirst ? 0 : 1];
  assert.equal(writeResult.status, kind === 'page' && !writeFirst ? 'rejected' : 'fulfilled');
  if (kind === 'page' && !writeFirst) assert.equal(writeResult.reason.code, 'NOT_FOUND');
  if (kind === 'description' && !writeFirst) assert.equal(writeResult.value, null);
  assert.equal(results[writeFirst ? 1 : 0].value, true);
  if (kind === 'page') {
    const rows = await db.query('SELECT id FROM project_pages WHERE project_id = $1 AND title = $2', [project.id, 'Editor race page']);
    assert.equal(rows.rows.length, writeFirst ? 1 : 0);
  } else {
    const current = await db.query('SELECT description FROM projects WHERE id = $1', [project.id]);
    assert.equal(current.rows[0].description, writeFirst ? 'Editor race description' : previousDescription);
  }
}

async function assertConcurrentPageUpdatesConflict(store, db, project, owner, editor, applicationName) {
  const page = await store.createProjectPage(owner.id, project.id, { title: 'Concurrent page' });
  const update = (title) => () => store.updateProjectPage(editor.id, page.id, {
    title, expectedRevision: page.revision,
  });
  const results = await queueUnderProjectLock(db, project.id, applicationName, [
    update('First concurrent title'), update('Second concurrent title'),
  ]);

  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  const conflict = results.find((result) => result.status === 'rejected');
  assert.equal(conflict?.reason.status, 409);
  assert.equal(conflict?.reason.code, 'REVISION_CONFLICT');
  const current = await store.listProjectPages(editor.id, project.id);
  assert.equal(current.find((item) => item.id === page.id).revision, page.revision + 1);
  assert.ok(['First concurrent title', 'Second concurrent title'].includes(current.find((item) => item.id === page.id).title));
}

async function assertTaskTransferRevocationOrder(store, db, project, owner, member, applicationName) {
  const transferFirstTask = await store.createTask(owner.id, { title: 'Transfer before revoke', projectId: project.id });
  const transferFirst = await queueUnderProjectLock(db, project.id, applicationName, [
    () => store.updateTask(owner.id, transferFirstTask.id, { ownerId: member.id }),
    () => store.removeMember(owner.id, project.id, member.id),
  ]);
  assert.equal(transferFirst[0].status, 'fulfilled');
  assert.equal(transferFirst[1].reason?.code, 'PROJECT_MEMBER_HAS_TASKS');
  assert.equal((await store.getTaskById(owner.id, transferFirstTask.id)).ownerId, member.id);
  await store.updateTask(owner.id, transferFirstTask.id, { ownerId: owner.id });

  const revokeFirstTask = await store.createTask(owner.id, { title: 'Revoke before transfer', projectId: project.id });
  const revokeFirst = await queueUnderProjectLock(db, project.id, applicationName, [
    () => store.removeMember(owner.id, project.id, member.id),
    () => store.updateTask(owner.id, revokeFirstTask.id, { ownerId: member.id }),
  ]);
  assert.equal(revokeFirst[0].value, true);
  assert.equal(revokeFirst[1].status, 'rejected');
  assert.equal(revokeFirst[1].reason.code, 'VALIDATION_ERROR');
  assert.equal((await store.getTaskById(owner.id, revokeFirstTask.id)).ownerId, owner.id);
  await store.addMember(owner.id, project.id, { username: member.username, role: 'editor' });
}

async function assertOppositeProjectMoves(store, db, owner, firstProject, suffix, applicationName) {
  const secondProject = await store.createProject(owner.id, { name: `Authorization move ${suffix}` });
  const firstTask = await store.createTask(owner.id, { title: 'First move', projectId: firstProject.id });
  const secondTask = await store.createTask(owner.id, { title: 'Second move', projectId: secondProject.id });
  const results = await queueUnderProjectLocks(db, [firstProject.id, secondProject.id], applicationName, [
    () => store.updateTask(owner.id, firstTask.id, { projectId: secondProject.id }),
    () => store.updateTask(owner.id, secondTask.id, { projectId: firstProject.id }),
  ]);

  assert.equal(results.every((result) => result.status === 'fulfilled'), true);
  assert.equal((await store.getTaskById(owner.id, firstTask.id)).projectId, secondProject.id);
  assert.equal((await store.getTaskById(owner.id, secondTask.id)).projectId, firstProject.id);
  return secondProject.id;
}

function assertOneMembershipChangeSucceeded(results) {
  assert.equal(results.filter((result) => result.status === 'fulfilled' && result.value !== false).length, 1);
  const rejected = results.filter((result) => result.status === 'rejected');
  assert.equal(rejected.length, 1, 'the operation losing the membership race must be denied');
  const expectedDenial = rejected[0].reason.status === 404
    ? ['NOT_FOUND', 404]
    : ['PROJECT_FORBIDDEN', 403];
  assert.equal(rejected[0].reason.code, expectedDenial[0]);
  assert.equal(rejected[0].reason.status, expectedDenial[1]);
}

async function createSharedProject(store, owner, member, suffix) {
  const project = await store.createProject(owner.id, { name: `Authorization ${suffix}` });
  await store.addMember(owner.id, project.id, { username: member.username, role: 'owner' });
  return project;
}

async function countOwners(db, projectId) {
  const result = await db.query(
    "SELECT COUNT(*)::int AS owners FROM project_members WHERE project_id = $1 AND role = 'owner'",
    [projectId]
  );
  return Number(result.rows[0].owners);
}

async function memberRoles(db, projectId) {
  const result = await db.query('SELECT role FROM project_members WHERE project_id = $1 ORDER BY role', [projectId]);
  return result.rows.map((row) => row.role);
}

async function assertOwnerDemotionOrder(db, project, applicationName, operations, label) {
  const results = await queueUnderProjectLock(db, project.id, applicationName, operations);
  assertOneMembershipChangeSucceeded(results);
  assert.equal(await countOwners(db, project.id), 1, label);
  assert.deepEqual(await memberRoles(db, project.id), ['owner', 'viewer'], 'both membership rows persist after demotion');
}

async function raceOwnerDemotions(store, db, project, users, applicationName) {
  const demoteAlice = () => store.updateMember(users[1], project.id, users[0], { role: 'viewer' });
  const demoteBob = () => store.updateMember(users[0], project.id, users[1], { role: 'viewer' });
  await assertOwnerDemotionOrder(db, project, applicationName, [demoteBob, demoteAlice], 'first-order demotions retain one owner');
  const ownerId = (await db.query("SELECT user_id FROM project_members WHERE project_id = $1 AND role = 'owner'", [project.id])).rows[0].user_id;
  const otherId = users.find((id) => id !== ownerId);
  await store.updateMember(ownerId, project.id, otherId, { role: 'owner' });
  await assertOwnerDemotionOrder(db, project, applicationName, [demoteAlice, demoteBob], 'reverse-order demotions retain one owner');
}

async function assertMemberRemovalOrder(db, project, applicationName, operations, label) {
  const results = await queueUnderProjectLock(db, project.id, applicationName, operations);
  assertOneMembershipChangeSucceeded(results);
  assert.equal(await countOwners(db, project.id), 1, label);
  assert.deepEqual(await memberRoles(db, project.id), ['owner'], 'the surviving owner is persisted alone');
}

async function raceMemberRemovals(store, db, project, users, names, applicationName) {
  const removeAlice = () => store.removeMember(users[0], project.id, users[1]);
  const removeBob = () => store.removeMember(users[1], project.id, users[0]);
  await assertMemberRemovalOrder(db, project, applicationName, [removeAlice, removeBob], 'first-order removals retain one owner');
  const ownerId = (await db.query("SELECT user_id FROM project_members WHERE project_id = $1 AND role = 'owner'", [project.id])).rows[0].user_id;
  const missingMember = users.find((id) => id !== ownerId);
  const username = missingMember === users[0] ? names[0] : names[1];
  await store.addMember(ownerId, project.id, { username, role: 'owner' });
  const removeFirst = () => store.removeMember(ownerId, project.id, missingMember);
  const removeSecond = () => store.removeMember(missingMember, project.id, ownerId);
  await assertMemberRemovalOrder(db, project, applicationName, [removeSecond, removeFirst], 'reverse-order removals retain one owner');
}

test('PostgreSQL serializes task and project authorization races', {
  skip: !connectionString && process.env.CI !== 'true',
}, async () => {
  assert.ok(connectionString, 'AUTHORIZATION_DATABASE_URL must be set in CI');
  const applicationName = `ledger-auth-${process.pid}`;
  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.set('application_name', applicationName);
  const db = createDatabase({ databaseUrl: databaseUrl.toString() });
  const store = createStore(db);
  const suffix = `${process.pid}-${Date.now()}`;
  const users = [];
  const projects = [];
  try {
    await db.initSchema();
    assert.equal(db.getMode(), 'pg', 'the integration test must use PostgreSQL, never PGlite');
    const version = await db.query('SHOW server_version_num');
    assert.ok(Number(version.rows[0].server_version_num) >= 170000, 'authorization race checks require PostgreSQL 17');
    const alice = await store.createUser({ username: `auth-a-${suffix}`, password: 'StrongPass!234' });
    const bob = await store.createUser({ username: `auth-b-${suffix}`, password: 'StrongPass!234' });
    users.push(alice.id, bob.id);
    const project = await createSharedProject(store, alice, bob, suffix);
    projects.push(project.id);
    await assertShareCandidateRevocationOrder({ store, db, project, owner: alice, worker: bob,
      applicationName, readFirst: false, queueUnderProjectLock });
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'owner' });
    await assertShareCandidateRevocationOrder({ store, db, project, owner: alice, worker: bob,
      applicationName, readFirst: true, queueUnderProjectLock });
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'editor' });
    await assertTaskHistoryRevocationOrder({ store, db, project, owner: alice, worker: bob, applicationName, queueUnderProjectLock, queueUnderTaskLifecycleLock });
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'owner' });
    projects.push(await assertOppositeProjectMoves(store, db, alice, project, suffix, applicationName));
    await assertTaskTransferRevocationOrder(store, db, project, alice, bob, applicationName);
    await assertWorkLogDeleteOrder(store, db, project, alice.id, bob.id, applicationName, false);
    await assertWorkLogDeleteOrder(store, db, project, alice.id, bob.id, applicationName, true);
    await attachmentRaces.assertAttachmentDeleteOrder({ store, db, project, ownerId: alice.id, applicationName,
      uploadFirst: false, queueUnderTaskLifecycleLock });
    await attachmentRaces.assertAttachmentDeleteOrder({ store, db, project, ownerId: alice.id, applicationName,
      uploadFirst: true, queueUnderTaskLifecycleLock });
    await attachmentRaces.assertProjectAttachmentUploadRevocationOrders({ store, db, project,
      owner: alice, worker: bob, applicationName, queueUnderProjectLock });
    await attachmentRaces.assertTaskAttachmentUploadRevocationOrders({ store, db, project,
      owner: alice, worker: bob, applicationName, queueUnderProjectLock });
    await assertProjectRevocationOrder(store, db, project, alice.id, bob.id, applicationName, false);
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'editor' });
    await assertProjectRevocationOrder(store, db, project, alice.id, bob.id, applicationName, true);
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'editor' });
    await assertChildRevocationOrder(store, db, project, alice, bob, applicationName, 'comment', false, queueUnderProjectLock);
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'editor' });
    await assertChildRevocationOrder(store, db, project, alice, bob, applicationName, 'comment', true, queueUnderProjectLock);
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'viewer' });
    await assertProjectCommentRevocationOrder(store, db, project, alice, bob, applicationName, false);
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'viewer' });
    await assertProjectCommentRevocationOrder(store, db, project, alice, bob, applicationName, true);
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'editor' });
    await assertChildRevocationOrder(store, db, project, alice, bob, applicationName, 'subtask', false, queueUnderProjectLock);
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'editor' });
    await assertChildRevocationOrder(store, db, project, alice, bob, applicationName, 'subtask', true, queueUnderProjectLock);
    await assertProjectCommentMutationRevocationOrders({ store, db, project, owner: alice, worker: bob, applicationName, queueUnderProjectLock });
    await assertProjectPageMutationRevocationOrders({ store, db, project, owner: alice, worker: bob, applicationName, queueUnderProjectLock });
    await assertWorkLogDeleteRevocationOrders({ store, db, project, owner: alice, worker: bob, applicationName, queueUnderProjectLock });
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'editor' });
    await assertProjectEditorWriteRevocationOrder(store, db, project, alice, bob, applicationName, 'page', false);
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'editor' });
    await assertProjectEditorWriteRevocationOrder(store, db, project, alice, bob, applicationName, 'page', true);
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'editor' });
    await assertProjectEditorWriteRevocationOrder(store, db, project, alice, bob, applicationName, 'description', false);
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'editor' });
    await assertProjectEditorWriteRevocationOrder(store, db, project, alice, bob, applicationName, 'description', true);
    await resourceRaces.assertProjectPageOrderRevocation({ store, db, project, owner: alice, worker: bob, applicationName, queue: queueUnderProjectLock });
    await resourceRaces.assertSubtaskOrderRevocation({ store, db, project, owner: alice, worker: bob, applicationName, queue: queueUnderProjectLock });
    await resourceRaces.assertWorkLogUpdateRevocation({ store, db, project, owner: alice, worker: bob, applicationName, queue: queueUnderProjectLock });
    await resourceRaces.assertTaskFieldUpdateRevocation({ store, db, project, owner: alice, worker: bob, applicationName, queue: queueUnderProjectLock });
    await resourceRaces.assertTaskWriteDeactivationOrders({ store, db, project, owner: alice, worker: bob, applicationName, queue: queueUnderProjectLock });
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'viewer' });
    await assertDayExtraRevocationOrder({ store, db, project, owner: alice, worker: bob,
      applicationName, writeFirst: false, queueUnderProjectLock });
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'viewer' });
    await assertDayExtraRevocationOrder({ store, db, project, owner: alice, worker: bob,
      applicationName, writeFirst: true, queueUnderProjectLock });
    await store.addMember(alice.id, project.id, { username: bob.username, role: 'editor' });
    await assertConcurrentPageUpdatesConflict(store, db, project, alice, bob, applicationName);
    await store.updateMember(alice.id, project.id, bob.id, { role: 'owner' });
    await raceOwnerDemotions(store, db, project, users, applicationName);
    const removalProject = await createSharedProject(store, alice, bob, `${suffix}-removal`);
    projects.push(removalProject.id);
    await raceMemberRemovals(store, db, removalProject, users, [alice.username, bob.username], applicationName);
  } finally {
    if (projects.length) await db.query('DELETE FROM projects WHERE id = ANY($1::text[])', [projects]);
    if (users.length) await db.query('DELETE FROM users WHERE id = ANY($1::text[])', [users]);
    await db.close();
  }
});
