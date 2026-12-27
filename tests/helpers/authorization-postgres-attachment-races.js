'use strict';

/** PostgreSQL concurrency assertions for task-bound attachment lifecycles. */
const assert = require('node:assert/strict');

/**
 * Verify upload/delete races and both explicit serial orders.
 * @param {object} input Race fixture and lock queue.
 * @param {object} input.store Application store.
 * @param {object} input.db PostgreSQL database handle.
 * @param {{id: string}} input.project Shared project.
 * @param {string} input.ownerId Task owner ID.
 * @param {string} input.applicationName PostgreSQL application name used to observe waits.
 * @param {boolean} input.uploadFirst Whether the upload starts first in the race.
 * @param {Function} input.queueUnderTaskLifecycleLock Queues work behind a task lifecycle lock.
 * @returns {Promise<void>} Resolves when race and serial-order invariants hold.
 * @throws {AssertionError} When serialization or persisted attachment state is incorrect.
 */
async function assertAttachmentDeleteOrder({
  store, db, project, ownerId, applicationName, uploadFirst, queueUnderTaskLifecycleLock,
}) {
  const uploadTask = (taskId) => store.saveAttachment(ownerId, {
    filename: 'race.png', mime: 'image/png', buffer: Buffer.from('race'), projectId: project.id, taskId,
  });
  const task = await store.createTask(ownerId, { title: 'Attachment lifecycle race', projectId: project.id });
  const upload = () => uploadTask(task.id);
  const remove = () => store.deleteTask(ownerId, task.id, 'race-test');
  const results = await queueUnderTaskLifecycleLock(db, task.id, applicationName,
    uploadFirst ? [upload, remove] : [remove, upload]);
  const uploadResult = results[uploadFirst ? 0 : 1];
  const deleteResult = results[uploadFirst ? 1 : 0];
  assert.equal(deleteResult.status, 'fulfilled');
  assert.equal(deleteResult.value, true);
  if (uploadResult.status === 'rejected') assert.equal(uploadResult.reason.code, 'NOT_FOUND');
  else assert.ok(uploadResult.value?.id, 'a successful racing upload must finish before task deletion');
  await purgeAndCheck(store, db, ownerId, task.id);
  await checkSerialOrder(store, ownerId, project, uploadTask, uploadFirst);
}

async function purgeAndCheck(store, db, ownerId, taskId) {
  assert.equal(await store.purgeTask(ownerId, taskId), true);
  const attachments = await db.query('SELECT id FROM attachments WHERE task_id = $1', [taskId]);
  assert.deepEqual(attachments.rows, [], 'purge removes task attachments created before deletion');
}

async function checkSerialOrder(store, ownerId, project, uploadTask, uploadFirst) {
  const task = await store.createTask(ownerId, { title: 'Ordered attachment lifecycle', projectId: project.id });
  if (uploadFirst) {
    await uploadTask(task.id);
    assert.equal(await store.deleteTask(ownerId, task.id, 'race-test'), true);
  } else {
    assert.equal(await store.deleteTask(ownerId, task.id, 'race-test'), true);
    await assert.rejects(() => uploadTask(task.id), { status: 404, code: 'NOT_FOUND' });
  }
  assert.equal(await store.purgeTask(ownerId, task.id), true);
}

module.exports = { assertAttachmentDeleteOrder };
