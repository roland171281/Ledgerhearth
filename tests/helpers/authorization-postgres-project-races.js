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
  assert.equal(results.every((result) => result.status === 'fulfilled'), true);
  assert.equal(results[writeFirst ? 0 : 1].status, 'fulfilled');
  assert.equal(Boolean(results[writeFirst ? 0 : 1].value), writeFirst);
  assert.equal(results[writeFirst ? 1 : 0].value, true);
  const rows = await db.query('SELECT id FROM day_extras WHERE user_id = $1 AND title = $2', [worker.id, title]);
  assert.equal(rows.rows.length, writeFirst ? 1 : 0);
}

/** Verify project-time creation and association updates serialize with revocation. */
async function assertProjectTimeRevocationOrders(input) {
  for (const writeFirst of [true, false]) {
    await ensureProjectMember(input, 'viewer');
    await assertDayExtraRevocationOrder({ ...input, writeFirst });
  }
  for (const updateFirst of [true, false]) await assertDayExtraAssociationRevocationOrder({ ...input, updateFirst });
}

async function ensureProjectMember({ store, db, project, owner, worker }, role = 'editor') {
  const member = await db.query('SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, worker.id]);
  if (member.rows.length) return store.updateMember(owner.id, project.id, worker.id, { role });
  return store.addMember(owner.id, project.id, { username: worker.username, role });
}

async function assertDayExtraAssociationRevocationOrder({ store, db, project, owner, worker, applicationName, updateFirst, queueUnderProjectLock }) {
  const member = await db.query('SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, worker.id]);
  if (!member.rows.length) await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
  const id = `race-extra-${updateFirst}`;
  const extra = await store.addExtra(worker.id, '2026-12-29', { title: id, hours: 1 });
  const before = await db.query('SELECT * FROM day_extras WHERE id = $1', [extra.id]);
  const update = () => store.updateExtra(worker.id, extra.id, { projectId: project.id, title: 'Linked race extra', hours: 2 });
  const remove = () => store.removeMember(owner.id, project.id, worker.id);
  const results = await queueUnderProjectLock(db, project.id, applicationName,
    updateFirst ? [update, remove] : [remove, update]);
  const changed = results[updateFirst ? 0 : 1];
  assert.equal(results.every((result) => result.status === 'fulfilled'), true);
  assert.equal(results[updateFirst ? 1 : 0].value, true);
  assert.equal(changed.value?.id ?? null, updateFirst ? extra.id : null);
  const after = await db.query('SELECT * FROM day_extras WHERE id = $1', [extra.id]);
  if (updateFirst) {
    assert.equal(after.rows[0].project_id, project.id);
    assert.equal(after.rows[0].title, 'Linked race extra');
    assert.equal(Number(after.rows[0].hours), 2);
  } else assert.deepEqual(after.rows, before.rows);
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
  assert.equal(listResult.status, readFirst ? 'fulfilled' : 'rejected');
  assert.equal(removeResult.value, true);
  if (readFirst) assert.equal(Array.isArray(listResult.value), true);
  else assert.equal(listResult.reason?.code, 'NOT_FOUND');
}

/** Verify task-history reads serialize with project membership removal in both orders.
 * @param {object} input Race fixture and lock queue.
 * @param {object} input.store Application store.
 * @param {object} input.db PostgreSQL database handle.
 * @param {{id: string}} input.project Shared project.
 * @param {{id: string}} input.owner Project owner.
 * @param {{id: string, username: string}} input.worker Member whose access is revoked.
 * @param {string} input.applicationName PostgreSQL application name used to observe lock waits.
 * @param {Function} input.queueUnderProjectLock Pins and queues operations behind a project lock.
 * @param {Function} input.queueUnderTaskLifecycleLock Pins and queues operations behind a task lock.
 * @returns {Promise<void>} Resolves when final outcomes match the serialized order.
 * @throws {AssertionError} When contention or authorization results do not match the order.
 */
async function assertTaskHistoryRevocationOrder({
  store, db, project, owner, worker, applicationName, queueUnderProjectLock, queueUnderTaskLifecycleLock,
}) {
  const task = await store.createTask(owner.id, { title: 'History authorization race', projectId: project.id });
  const remove = () => store.removeMember(owner.id, project.id, worker.id);
  const read = () => store.getTaskHistory(worker.id, task.id);
  const denied = await queueUnderProjectLock(db, project.id, applicationName, [remove, read]);
  assert.equal(denied[0].status, 'fulfilled');
  assert.equal(denied[0].value, true);
  assert.equal(denied[1].status, 'rejected');
  assert.equal(denied[1].reason?.code, 'NOT_FOUND');
  await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
  const allowed = await queueUnderProjectLock(db, project.id, applicationName, [read, remove]);
  assert.equal(allowed.every((result) => result.status === 'fulfilled'), true);
  assert.equal(Array.isArray(allowed[0].value), true);
  assert.equal(allowed[1].value, true);

  for (const readFirst of [true, false]) {
    await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
    const task = await store.createTask(worker.id, { title: `History transfer race ${readFirst}`, projectId: project.id });
    // Seed a legacy task owner without membership; the API rejects removing owners with live tasks.
    await db.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, worker.id]);
    const read = () => store.getTaskHistory(worker.id, task.id);
    const transfer = () => store.updateTask(worker.id, task.id, { ownerId: owner.id });
    const results = await queueUnderTaskLifecycleLock(
      db, task.id, applicationName, readFirst ? [read, transfer] : [transfer, read]
    );
    const readResult = results[readFirst ? 0 : 1];
    const transferResult = results[readFirst ? 1 : 0];
    assert.equal(transferResult.status, 'fulfilled');
    if (readFirst) assert.equal(Array.isArray(readResult.value), true);
    else {
      assert.equal(readResult.status, 'rejected');
      assert.equal(readResult.reason?.code, 'NOT_FOUND');
    }
    assert.equal((await db.query('SELECT owner_id FROM tasks WHERE id = $1', [task.id])).rows[0].owner_id, owner.id);
  }
}

const assert = require('node:assert/strict');

/** Verify child create/update/delete writes serialize with membership removal in both orders. */
async function assertChildRevocationOrder(store, db, project, owner, worker, applicationName, kind, writeFirst, queue) {
  const task = await store.createTask(owner.id, { title: `${kind} revocation race`, projectId: project.id });
  const table = kind === 'comment' ? 'comments' : 'subtasks';
  const seed = () => kind === 'comment'
    ? store.addComment(worker.id, task.id, { text: 'before update' })
    : store.addSubtask(worker.id, task.id, { title: 'before update' });
  const remove = () => store.removeMember(owner.id, project.id, worker.id);
  const create = seed;
  const created = await queue(db, project.id, applicationName, writeFirst ? [create, remove] : [remove, create]);
  assert.equal(created.every((result) => result.status === 'fulfilled'), true);
  assert.equal(created[writeFirst ? 1 : 0].value, true);
  assert.equal(Boolean(created[writeFirst ? 0 : 1].value), writeFirst);
  const initial = await db.query(`SELECT id FROM ${table} WHERE task_id = $1 AND user_id = $2`, [task.id, worker.id]);
  assert.equal(initial.rows.length, writeFirst ? 1 : 0);

  await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
  const child = await seed();
  const update = kind === 'comment'
    ? () => store.updateComment(worker.id, child.id, { text: 'after update' })
    : () => store.updateSubtask(worker.id, child.id, { title: 'after update' });
  const updated = await queue(db, project.id, applicationName, writeFirst ? [update, remove] : [remove, update]);
  assert.equal(updated.every((result) => result.status === 'fulfilled'), true);
  assert.equal(updated[writeFirst ? 1 : 0].value, true);
  assert.equal(Boolean(updated[writeFirst ? 0 : 1].value), writeFirst);
  const column = kind === 'comment' ? 'text' : 'title';
  const updatedRows = await db.query(`SELECT ${column} FROM ${table} WHERE id = $1`, [child.id]);
  assert.equal(updatedRows.rows[0]?.[column] || null, writeFirst ? 'after update' : 'before update');

  await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
  const removable = await seed();
  const deleteChild = kind === 'comment'
    ? () => store.deleteComment(worker.id, removable.id)
    : () => store.deleteSubtask(worker.id, removable.id);
  const deleted = await queue(db, project.id, applicationName, writeFirst ? [deleteChild, remove] : [remove, deleteChild]);
  assert.equal(deleted.every((result) => result.status === 'fulfilled'), true);
  assert.equal(deleted[writeFirst ? 1 : 0].value, true);
  assert.equal(Boolean(deleted[writeFirst ? 0 : 1].value), writeFirst);
  const deletedRows = await db.query(`SELECT id FROM ${table} WHERE id = $1`, [removable.id]);
  assert.equal(deletedRows.rows.length, writeFirst ? 0 : 1);
}

/** Verify project-comment update/delete serialize with membership removal in both orders. */
async function assertProjectCommentMutationRevocationOrders({ store, db, project, owner, worker, applicationName, queueUnderProjectLock }) {
  for (const action of ['update', 'delete']) {
    for (const writeFirst of [true, false]) {
      await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
      const comment = await store.addProjectComment(worker.id, project.id, { text: 'before mutation' });
      const write = action === 'update'
        ? () => store.updateProjectComment(worker.id, comment.id, { text: 'after mutation' })
        : () => store.deleteProjectComment(worker.id, comment.id);
      const remove = () => store.removeMember(owner.id, project.id, worker.id);
      const results = await queueUnderProjectLock(
        db, project.id, applicationName, writeFirst ? [write, remove] : [remove, write]
      );
      assert.equal(results.every((result) => result.status === 'fulfilled'), true);
      assert.equal(results[writeFirst ? 1 : 0].value, true);
      assert.equal(Boolean(results[writeFirst ? 0 : 1].value), writeFirst);
      const rows = await db.query('SELECT text FROM project_comments WHERE id = $1', [comment.id]);
      assert.equal(rows.rows.length, action === 'delete' && writeFirst ? 0 : 1);
      if (rows.rows[0]) assert.equal(rows.rows[0].text, writeFirst ? 'after mutation' : 'before mutation');
    }
  }
}

/** Verify project-page update/delete serialize with membership removal in both orders. */
async function assertProjectPageMutationRevocationOrders({ store, db, project, owner, worker, applicationName, queueUnderProjectLock }) {
  for (const action of ['update', 'delete']) {
    for (const writeFirst of [true, false]) {
      await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
      const page = await store.createProjectPage(owner.id, project.id, { title: `Page ${action} ${writeFirst}` });
      const write = action === 'update'
        ? () => store.updateProjectPage(worker.id, page.id, { title: 'Updated page' })
        : () => store.deleteProjectPage(worker.id, page.id);
      const remove = () => store.removeMember(owner.id, project.id, worker.id);
      const results = await queueUnderProjectLock(
        db, project.id, applicationName, writeFirst ? [write, remove] : [remove, write]
      );
      assert.equal(results[writeFirst ? 1 : 0].value, true);
      const writeResult = results[writeFirst ? 0 : 1];
      assert.equal(writeResult.status, writeFirst ? 'fulfilled' : 'rejected');
      if (!writeFirst) assert.equal(writeResult.reason?.code, 'NOT_FOUND');
      const rows = await db.query('SELECT title FROM project_pages WHERE id = $1', [page.id]);
      assert.equal(rows.rows.length, action === 'delete' && writeFirst ? 0 : 1);
      if (rows.rows[0]) assert.equal(rows.rows[0].title, action === 'update' && writeFirst ? 'Updated page' : `Page ${action} ${writeFirst}`);
    }
  }
}

/** Verify actor-owned work-log deletion serializes with membership removal in both orders. */
async function assertWorkLogDeleteRevocationOrders({ store, db, project, owner, worker, applicationName, queueUnderProjectLock }) {
  const task = await store.createTask(owner.id, { title: 'Work-log membership race', projectId: project.id });
  for (const writeFirst of [true, false]) {
    await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
    const date = writeFirst ? '2026-12-29' : '2026-12-30';
    await store.setWorkLog(worker.id, task.id, date, 1.5, 'race-test');
    const removeLog = () => store.deleteWorkLog(worker.id, task.id, date, 'race-test');
    const removeMember = () => store.removeMember(owner.id, project.id, worker.id);
    const results = await queueUnderProjectLock(
      db, project.id, applicationName, writeFirst ? [removeLog, removeMember] : [removeMember, removeLog]
    );
    assert.equal(results.every((result) => result.status === 'fulfilled'), true);
    assert.equal(results[writeFirst ? 0 : 1].value, writeFirst);
    assert.equal(results[writeFirst ? 1 : 0].value, true);
    const rows = await db.query('SELECT user_id FROM work_logs WHERE user_id = $1 AND task_id = $2 AND work_date = $3', [worker.id, task.id, date]);
    assert.equal(rows.rows.length, writeFirst ? 0 : 1);
  }
}
module.exports = {
  assertDayExtraRevocationOrder,
  assertProjectTimeRevocationOrders,
  assertChildRevocationOrder,
  assertProjectCommentMutationRevocationOrders,
  assertProjectPageMutationRevocationOrders,
  assertWorkLogDeleteRevocationOrders,
  assertShareCandidateRevocationOrder,
  assertTaskHistoryRevocationOrder,
};
