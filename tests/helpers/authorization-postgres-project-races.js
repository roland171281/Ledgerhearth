'use strict';

/** PostgreSQL concurrency assertions for project-scoped resources. */

/** Verify project-time writes serialize with membership removal in both orders.
 * @param {object} input Race fixture and lock queue.
 * @param {object} input.store Application store.
 * @param {object} input.db PostgreSQL database handle.
 * @param {{id: string}} input.project Shared project.
 * @param {{id: string}} input.owner Project owner.
 * @param {{id: string}} input.worker Member whose access is revoked.
 * @param {string} input.applicationName PostgreSQL application name used to observe lock waits.
 * @param {boolean} input.writeFirst Whether extra creation precedes member removal.
 * @param {Function} input.queueUnderProjectLock Pins and queues operations behind a project lock.
 * @returns {Promise<void>} Resolves when final persistence matches the serialized order.
 * @throws {AssertionError} When contention or persisted state does not match the expected order.
 */
async function assertDayExtraRevocationOrder({
  store, db, project, owner, worker, applicationName, writeFirst, queueUnderProjectLock,
}) {
  const title = `Project time race ${writeFirst}`;
  const write = () => store.addExtra(worker.id, '2026-12-26', { title, hours: 1, projectId: project.id });
  const remove = () => store.removeMember(owner.id, project.id, worker.id);
  const operations = writeFirst ? [write, remove] : [remove, write];
  const results = await queueUnderProjectLock(db, project.id, applicationName, operations);
  assert.equal(results[writeFirst ? 0 : 1].status, 'fulfilled');
  assert.equal(Boolean(results[writeFirst ? 0 : 1].value), writeFirst);
  assert.equal(results[writeFirst ? 1 : 0].value, true);
  const rows = await db.query('SELECT id FROM day_extras WHERE user_id = $1 AND title = $2', [worker.id, title]);
  assert.equal(rows.rows.length, writeFirst ? 1 : 0);
}

/** Verify owner candidate reads serialize with membership removal in both orders.
 * @param {object} input Race fixture and lock queue.
 * @param {object} input.store Application store.
 * @param {{id: string}} input.project Shared project.
 * @param {{id: string}} input.owner Project owner removing the member.
 * @param {{id: string}} input.worker Owner whose access is revoked.
 * @param {string} input.applicationName PostgreSQL application name used to observe lock waits.
 * @param {boolean} input.readFirst Whether candidate listing precedes removal.
 * @param {Function} input.queueUnderProjectLock Pins and queues operations behind a project lock.
 * @returns {Promise<void>} Resolves when final outcomes match the serialized order.
 * @throws {AssertionError} When contention or authorization results do not match the order.
 */
async function assertShareCandidateRevocationOrder({
  store, db, project, owner, worker, applicationName, readFirst, queueUnderProjectLock,
}) {
  const list = () => store.listShareCandidates(worker.id, project.id);
  const remove = () => store.removeMember(owner.id, project.id, worker.id);
  const results = await queueUnderProjectLock(
    db, project.id, applicationName, readFirst ? [list, remove] : [remove, list]
  );
  const listResult = results[readFirst ? 0 : 1];
  const removeResult = results[readFirst ? 1 : 0];
  assert.equal(removeResult.value, true);
  if (readFirst) assert.equal(Array.isArray(listResult.value), true);
  else assert.equal(listResult.reason?.code, 'NOT_FOUND');
}

const assert = require('node:assert/strict');
module.exports = { assertDayExtraRevocationOrder, assertShareCandidateRevocationOrder };
