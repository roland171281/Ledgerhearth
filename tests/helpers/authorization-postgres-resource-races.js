'use strict';

/** Additional PostgreSQL membership and account revocation assertions. */
const assert = require('node:assert/strict');

/** Check page reorder versus membership removal in both orders. */
async function assertProjectPageOrderRevocation({ store, db, project, owner, worker, applicationName, queue }) {
  for (const writeFirst of [true, false]) {
    await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
    const pages = (await Promise.all(['Page A', 'Page B'].map((title) => store.createProjectPage(owner.id, project.id, { title })))).sort((a, b) => a.position - b.position);
    const write = () => store.reorderProjectPages(worker.id, project.id, pages.map((page) => page.id).reverse());
    const remove = () => store.removeMember(owner.id, project.id, worker.id);
    const results = await queue(db, project.id, applicationName, writeFirst ? [write, remove] : [remove, write]);
    const writeResult = results[writeFirst ? 0 : 1];
    assert.equal(results[writeFirst ? 1 : 0].value, true);
    assert.equal(writeResult.status, writeFirst ? 'fulfilled' : 'rejected');
    if (!writeFirst) assert.equal(writeResult.reason?.code, 'NOT_FOUND');
    const rows = await db.query('SELECT id FROM project_pages WHERE id = ANY($1::text[]) ORDER BY position', [pages.map((page) => page.id)]);
    assert.deepEqual(rows.rows.map((row) => row.id), writeFirst ? pages.map((page) => page.id).reverse() : pages.map((page) => page.id));
  }
}

/** Check subtask reorder versus membership removal in both orders. */
async function assertSubtaskOrderRevocation({ store, db, project, owner, worker, applicationName, queue }) {
  for (const writeFirst of [true, false]) {
    await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
    const task = await store.createTask(owner.id, { title: `Subtask order ${writeFirst}`, projectId: project.id });
    const children = [];
    for (const title of ['Subtask A', 'Subtask B']) children.push(await store.addSubtask(worker.id, task.id, { title }));
    const write = () => store.reorderSubtasks(worker.id, task.id, children.map((item) => item.id).reverse());
    const remove = () => store.removeMember(owner.id, project.id, worker.id);
    const results = await queue(db, project.id, applicationName, writeFirst ? [write, remove] : [remove, write]);
    assert.equal(results.every((result) => result.status === 'fulfilled'), true);
    assert.equal(results[writeFirst ? 1 : 0].value, true);
    assert.equal(results[writeFirst ? 0 : 1].value, writeFirst);
    const rows = await db.query('SELECT id FROM subtasks WHERE task_id = $1 ORDER BY position', [task.id]);
    assert.deepEqual(rows.rows.map((row) => row.id), writeFirst ? children.map((item) => item.id).reverse() : children.map((item) => item.id));
  }
}

/** Check work-log update versus membership removal in both orders. */
async function assertWorkLogUpdateRevocation({ store, db, project, owner, worker, applicationName, queue }) {
  const task = await store.createTask(owner.id, { title: 'Work-log update race', projectId: project.id });
  for (const writeFirst of [true, false]) {
    await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
    const date = writeFirst ? '2026-12-31' : '2027-01-01';
    await store.setWorkLog(worker.id, task.id, date, 1, 'race-test');
    const write = () => store.setWorkLog(worker.id, task.id, date, 2, 'race-test');
    const remove = () => store.removeMember(owner.id, project.id, worker.id);
    const results = await queue(db, project.id, applicationName, writeFirst ? [write, remove] : [remove, write]);
    assert.equal(results.every((result) => result.status === 'fulfilled'), true);
    assert.equal(results[writeFirst ? 1 : 0].value, true);
    assert.equal(results[writeFirst ? 0 : 1].value?.hours ?? null, writeFirst ? 2 : null);
    const row = await db.query('SELECT hours FROM work_logs WHERE user_id = $1 AND task_id = $2 AND work_date = $3', [worker.id, task.id, date]);
    assert.equal(row.rows[0] ? Number(row.rows[0].hours) : null, writeFirst ? 2 : 1);
  }
}

/** Check task-field update versus membership removal in both orders. */
async function assertTaskFieldUpdateRevocation({ store, db, project, owner, worker, applicationName, queue }) {
  for (const writeFirst of [true, false]) {
    await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
    const original = `Task update ${writeFirst}`;
    const task = await store.createTask(owner.id, { title: original, projectId: project.id });
    const write = () => store.updateTask(worker.id, task.id, { title: 'Updated before revocation' });
    const remove = () => store.removeMember(owner.id, project.id, worker.id);
    const results = await queue(db, project.id, applicationName, writeFirst ? [write, remove] : [remove, write]);
    assert.equal(results.every((result) => result.status === 'fulfilled'), true);
    assert.equal(results[writeFirst ? 1 : 0].value, true);
    assert.equal(results[writeFirst ? 0 : 1].value?.title ?? null, writeFirst ? 'Updated before revocation' : null);
    const row = await db.query('SELECT title FROM tasks WHERE id = $1', [task.id]);
    assert.equal(row.rows[0].title, writeFirst ? 'Updated before revocation' : original);
  }
}

/** Check that an owner task write queued first commits before deactivation. */
async function assertOwnerWriteBeforeDeactivation({ store, db, project, owner, worker, applicationName, queue }) {
  await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
  await store.updateMember(owner.id, project.id, worker.id, { role: 'owner' });
  const task = await store.createTask(worker.id, { title: 'Deactivation write', projectId: project.id });
  const write = () => store.updateTask(worker.id, task.id, { title: 'Updated before deactivation' });
  const deactivate = () => store.setUserActive(worker.id, false);
  const results = await queue(db, project.id, applicationName, [write, deactivate]);
  assert.equal(results.every((result) => result.status === 'fulfilled'), true);
  assert.equal(results[1].value?.is_active, false);
  assert.equal(results[0].value?.title, 'Updated before deactivation');
  const row = await db.query('SELECT title FROM tasks WHERE id = $1', [task.id]);
  assert.equal(row.rows[0].title, 'Updated before deactivation');
  await store.setUserActive(worker.id, true);
  await store.updateTask(worker.id, task.id, { ownerId: owner.id });
  await store.updateMember(owner.id, project.id, worker.id, { role: 'editor' });
  await store.removeMember(owner.id, project.id, worker.id);
}

module.exports = {
  assertProjectPageOrderRevocation,
  assertSubtaskOrderRevocation,
  assertWorkLogUpdateRevocation,
  assertTaskFieldUpdateRevocation,
  assertOwnerWriteBeforeDeactivation,
};
