'use strict';

/** Lock and persistence helpers shared by PostgreSQL deactivation race cases. */
const assert = require('node:assert/strict');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function queueUnderUserRowLock(db, userId, applicationName, operations) {
  const release = deferred();
  const ready = deferred();
  const holder = db.transaction(async (tx) => {
    await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    ready.resolve();
    await release.promise;
  });
  holder.catch(ready.reject);
  await ready.promise;
  const queued = [];
  try {
    for (const operation of operations) {
      queued.push(operation());
      await waitForLockWait(db, applicationName, queued.length);
    }
  } finally {
    release.resolve();
    await holder.catch(() => {});
    await Promise.allSettled(queued);
  }
  return Promise.allSettled(queued);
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
  assert.fail('The protected write did not wait for the account row lock');
}

async function captureProjectRows(db, projectId) {
  const project = await db.query('SELECT * FROM projects WHERE id = $1', [projectId]);
  const state = { project: project.rows };
  for (const [name, table, order] of [
    ['pages', 'project_pages', 'id'],
    ['comments', 'project_comments', 'id'], ['history', 'project_history', 'rev'],
    ['attachments', 'attachments', 'id'],
  ]) {
    state[name] = (await db.query(`SELECT * FROM ${table} WHERE project_id = $1 ORDER BY ${order}`, [projectId])).rows;
  }
  state.links = (await db.query(
    "SELECT * FROM links WHERE (from_type = 'project' AND from_id = $1) OR (from_type = 'project_page' AND from_id = ANY(SELECT id FROM project_pages WHERE project_id = $1)) ORDER BY id",
    [projectId]
  )).rows;
  return state;
}

async function assertMutationOrder({ store, db, worker, applicationName, snapshot, write, writeFirst, label, assertAllowed, assertDenied }) {
  const before = await snapshot();
  const deactivate = () => store.setUserActive(worker.id, false);
  const operations = writeFirst ? [write, deactivate] : [deactivate, write];
  const results = await queueUnderUserRowLock(db, worker.id, applicationName, operations);
  const mutation = results[writeFirst ? 0 : 1];
  const deactivation = results[writeFirst ? 1 : 0];
  assert.equal(deactivation.status, 'fulfilled', `${label}: account deactivation completes`);
  assert.equal(deactivation.value?.is_active, false, `${label}: account is inactive`);
  const after = await snapshot();
  if (writeFirst) {
    assert.equal(mutation.status, 'fulfilled', `${label}: write committed before revocation`);
    assertAllowed(mutation.value, before, after);
  } else {
    assertDenied(mutation);
    assert.deepEqual(after, before, `${label}: revoked write has no persisted side effects`);
  }
  await store.setUserActive(worker.id, true);
}

function assertDeniedValue(result, value, label) {
  assert.equal(result.status, 'fulfilled', label);
  assert.equal(result.value, value, label);
}

function assertDeniedHttp(result, status, code, label) {
  assert.equal(result.status, 'rejected', label);
  assert.equal(result.reason?.status, status, label);
  assert.equal(result.reason?.code, code, label);
}

async function ensureEditor(store, db, owner, project, worker) {
  const membership = await db.query(
    'SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, worker.id]
  );
  if (membership.rows.length) return store.updateMember(owner.id, project.id, worker.id, { role: 'editor' });
  return store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
}

module.exports = { queueUnderUserRowLock, captureProjectRows, assertMutationOrder, assertDeniedValue, assertDeniedHttp, ensureEditor };
