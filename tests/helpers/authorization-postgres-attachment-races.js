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

/** Verify project attachment uploads serialize with membership removal in both orders. */
async function assertProjectAttachmentUploadRevocationOrders({
  store, db, project, owner, worker, applicationName, queueUnderProjectLock,
}) {
  for (const uploadFirst of [true, false]) {
    await ensureProjectEditor(store, db, project, owner, worker);
    const filename = `project-race-${uploadFirst}.png`;
    const write = () => store.saveAttachment(worker.id, {
      filename, mime: 'image/png', buffer: Buffer.from(filename), projectId: project.id,
    });
    const remove = () => store.removeMember(owner.id, project.id, worker.id);
    const before = await projectAttachmentRows(db, project.id);
    const results = await queueUnderProjectLock(db, project.id, applicationName,
      uploadFirst ? [write, remove] : [remove, write]);
    const upload = results[uploadFirst ? 0 : 1];
    assert.equal(results[uploadFirst ? 1 : 0].value, true);
    assert.equal(upload.status, uploadFirst ? 'fulfilled' : 'rejected');
    const after = await projectAttachmentRows(db, project.id);
    if (uploadFirst) assertProjectAttachmentCreated(after, before, upload.value, worker, project, filename);
    else {
      assert.equal(upload.reason.status, 404);
      assert.equal(upload.reason.code, 'NOT_FOUND');
      assert.deepEqual(after, before);
    }
  }
  await ensureProjectEditor(store, db, project, owner, worker);
}

/** Verify task attachment uploads serialize with project membership removal in both orders. */
async function assertTaskAttachmentUploadRevocationOrders({
  store, db, project, owner, worker, applicationName, queueUnderProjectLock,
}) {
  for (const uploadFirst of [true, false]) {
    await ensureProjectEditor(store, db, project, owner, worker);
    const task = await store.createTask(owner.id, { title: `Task attachment race ${uploadFirst}`, projectId: project.id });
    const filename = `task-race-${uploadFirst}.png`;
    const write = () => store.saveAttachment(worker.id, {
      filename, mime: 'image/png', buffer: Buffer.from(filename), projectId: project.id, taskId: task.id,
    });
    const remove = () => store.removeMember(owner.id, project.id, worker.id);
    const before = await taskAttachmentState(db, project.id, task.id);
    const results = await queueUnderProjectLock(db, project.id, applicationName,
      uploadFirst ? [write, remove] : [remove, write]);
    const upload = results[uploadFirst ? 0 : 1];
    assert.equal(results[uploadFirst ? 1 : 0].value, true);
    assert.equal(upload.status, uploadFirst ? 'fulfilled' : 'rejected');
    const after = await taskAttachmentState(db, project.id, task.id);
    if (uploadFirst) assertTaskAttachmentCreated(after, before, upload.value, worker, task, filename);
    else {
      assert.equal(upload.reason.status, 404);
      assert.equal(upload.reason.code, 'NOT_FOUND');
      assert.deepEqual(after, before);
    }
  }
  await ensureProjectEditor(store, db, project, owner, worker);
}

async function ensureProjectEditor(store, db, project, owner, worker) {
  const membership = await db.query('SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, worker.id]);
  if (membership.rows.length) return store.updateMember(owner.id, project.id, worker.id, { role: 'editor' });
  return store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
}

function assertProjectAttachmentCreated(after, before, upload, worker, project, filename) {
  assert.equal(after.length, before.length + 1);
  const row = after.find((attachment) => attachment.id === upload?.id);
  assert.ok(row, 'the successful upload id must be persisted');
  assert.deepEqual(after.filter((attachment) => attachment.id !== row.id), before);
  assert.equal(row.user_id, worker.id);
  assert.equal(row.project_id, project.id);
  assert.equal(row.scope_type, 'project');
  assert.equal(row.filename, filename);
  assert.equal(row.mime, 'image/png');
  assert.deepEqual(Buffer.from(row.data), Buffer.from(filename));
}

async function taskAttachmentState(db, projectId, taskId) {
  const task = await db.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
  const history = await db.query('SELECT * FROM task_history WHERE task_id = $1 ORDER BY history_seq', [taskId]);
  const attachments = await db.query('SELECT * FROM attachments WHERE project_id = $1 OR task_id = $2 ORDER BY id', [projectId, taskId]);
  return { task: task.rows, history: history.rows, attachments: attachments.rows };
}

function assertTaskAttachmentCreated(after, before, upload, worker, task, filename) {
  assert.equal(after.attachments.length, before.attachments.length + 1);
  const row = after.attachments.find((attachment) => attachment.id === upload?.id);
  assert.ok(row, 'the successful upload id must be persisted');
  assert.deepEqual(after.attachments.filter((attachment) => attachment.id !== row.id), before.attachments);
  assert.equal(row.user_id, worker.id);
  assert.equal(row.project_id, null);
  assert.equal(row.task_id, task.id);
  assert.equal(row.scope_type, 'task');
  assert.equal(row.filename, filename);
  assert.equal(row.mime, 'image/png');
  assert.deepEqual(Buffer.from(row.data), Buffer.from(filename));
  assert.deepEqual(after.task, before.task);
  assert.deepEqual(after.history, before.history);
}

async function projectAttachmentRows(db, projectId) {
  const result = await db.query('SELECT * FROM attachments WHERE project_id = $1 ORDER BY id', [projectId]);
  return result.rows;
}

module.exports = {
  assertAttachmentDeleteOrder,
  assertProjectAttachmentUploadRevocationOrders,
  assertTaskAttachmentUploadRevocationOrders,
};
