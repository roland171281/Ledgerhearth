'use strict';

/** Additional PostgreSQL membership and account revocation assertions. */
const assert = require('node:assert/strict');
const deactivationRaces = require('./authorization-postgres-deactivation-races');

async function captureTaskRows(db, taskId) {
  const queries = {
    tasks: ['SELECT * FROM tasks WHERE id = $1', taskId],
    subtasks: ['SELECT * FROM subtasks WHERE task_id = $1 ORDER BY id', taskId],
    comments: ['SELECT * FROM comments WHERE task_id = $1 ORDER BY id', taskId],
    labels: ['SELECT * FROM task_labels WHERE task_id = $1 ORDER BY name', taskId],
    workLogs: ['SELECT * FROM work_logs WHERE task_id = $1 ORDER BY user_id, work_date', taskId],
    history: ['SELECT * FROM task_history WHERE task_id = $1 ORDER BY history_seq', taskId],
    attachments: ['SELECT * FROM attachments WHERE task_id = $1 ORDER BY id', taskId],
  };
  const state = {};
  for (const [name, [sql, id]] of Object.entries(queries)) state[name] = (await db.query(sql, [id])).rows;
  return state;
}

async function captureProjectPageRows(db, projectId) {
  const pages = await db.query('SELECT * FROM project_pages WHERE project_id = $1 ORDER BY id', [projectId]);
  const history = await db.query('SELECT * FROM project_history WHERE project_id = $1 ORDER BY rev', [projectId]);
  return { pages: pages.rows, history: history.rows };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function waitForLockWait(db, applicationName, expected) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const result = await db.query("SELECT COUNT(*)::int AS waiting FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'", [applicationName]);
    if (Number(result.rows[0].waiting) >= expected) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('The account write did not wait for the user row lock');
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

/** Check page reorder versus membership removal in both orders. */
async function assertProjectPageOrderRevocation({ store, db, project, owner, worker, applicationName, queue }) {
  for (const writeFirst of [true, false]) {
    await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
    const pages = (await Promise.all(['Page A', 'Page B'].map((title) => store.createProjectPage(owner.id, project.id, { title })))).sort((a, b) => a.position - b.position);
    const write = () => store.reorderProjectPages(worker.id, project.id, pages.map((page) => page.id).reverse());
    const remove = () => store.removeMember(owner.id, project.id, worker.id);
    const before = await captureProjectPageRows(db, project.id);
    const results = await queue(db, project.id, applicationName, writeFirst ? [write, remove] : [remove, write]);
    const writeResult = results[writeFirst ? 0 : 1];
    assert.equal(results[writeFirst ? 1 : 0].value, true);
    assert.equal(writeResult.status, writeFirst ? 'fulfilled' : 'rejected');
    if (!writeFirst) assert.equal(writeResult.reason?.code, 'NOT_FOUND');
    const rows = await db.query('SELECT id FROM project_pages WHERE id = ANY($1::text[]) ORDER BY position', [pages.map((page) => page.id)]);
    assert.deepEqual(rows.rows.map((row) => row.id), writeFirst ? pages.map((page) => page.id).reverse() : pages.map((page) => page.id));
    const after = await captureProjectPageRows(db, project.id);
    if (!writeFirst) assert.deepEqual(after, before);
    else assert.notDeepEqual(after.history, before.history);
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
    const before = await captureTaskRows(db, task.id);
    const results = await queue(db, project.id, applicationName, writeFirst ? [write, remove] : [remove, write]);
    assert.equal(results.every((result) => result.status === 'fulfilled'), true);
    assert.equal(results[writeFirst ? 1 : 0].value, true);
    assert.equal(results[writeFirst ? 0 : 1].value, writeFirst);
    const rows = await db.query('SELECT id FROM subtasks WHERE task_id = $1 ORDER BY position', [task.id]);
    assert.deepEqual(rows.rows.map((row) => row.id), writeFirst ? children.map((item) => item.id).reverse() : children.map((item) => item.id));
    const after = await captureTaskRows(db, task.id);
    if (!writeFirst) assert.deepEqual(after, before);
    else assert.equal(after.history.length, before.history.length + 1);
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
    const before = await captureTaskRows(db, task.id);
    const results = await queue(db, project.id, applicationName, writeFirst ? [write, remove] : [remove, write]);
    assert.equal(results.every((result) => result.status === 'fulfilled'), true);
    assert.equal(results[writeFirst ? 1 : 0].value, true);
    assert.equal(results[writeFirst ? 0 : 1].value?.hours ?? null, writeFirst ? 2 : null);
    const row = await db.query('SELECT hours FROM work_logs WHERE user_id = $1 AND task_id = $2 AND work_date = $3', [worker.id, task.id, date]);
    assert.equal(row.rows[0] ? Number(row.rows[0].hours) : null, writeFirst ? 2 : 1);
    const after = await captureTaskRows(db, task.id);
    if (!writeFirst) assert.deepEqual(after, before);
    else assert.equal(after.history.length, before.history.length + 1);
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
    const before = await captureTaskRows(db, task.id);
    const results = await queue(db, project.id, applicationName, writeFirst ? [write, remove] : [remove, write]);
    assert.equal(results.every((result) => result.status === 'fulfilled'), true);
    assert.equal(results[writeFirst ? 1 : 0].value, true);
    assert.equal(results[writeFirst ? 0 : 1].value?.title ?? null, writeFirst ? 'Updated before revocation' : null);
    const row = await db.query('SELECT title FROM tasks WHERE id = $1', [task.id]);
    assert.equal(row.rows[0].title, writeFirst ? 'Updated before revocation' : original);
    const after = await captureTaskRows(db, task.id);
    if (!writeFirst) assert.deepEqual(after, before);
    else assert.equal(after.history.length, before.history.length + 1);
  }
  await assertTaskCreateRevocationOrders({ store, db, project, owner, worker, applicationName, queue });
}

async function assertTaskCreateRevocationOrders({ store, db, project, owner, worker, applicationName, queue }) {
  for (const createFirst of [true, false]) {
    await ensureProjectEditor(store, db, project, owner, worker);
    const title = `Task create race ${createFirst}`;
    const create = () => store.createTask(worker.id, { title, projectId: project.id });
    const remove = () => store.removeMember(owner.id, project.id, worker.id);
    const results = await queue(db, project.id, applicationName, createFirst ? [create, remove] : [remove, create]);
    const created = results[createFirst ? 0 : 1];
    const revoked = results[createFirst ? 1 : 0];
    if (createFirst) {
      assert.equal(created.status, 'fulfilled');
      assert.equal(revoked.reason?.code, 'PROJECT_MEMBER_HAS_TASKS');
      const state = await captureTaskRows(db, created.value.id);
      assert.equal(state.tasks[0].title, title);
      assert.equal(state.history.at(-1).action, 'create');
      await store.updateTask(owner.id, created.value.id, { ownerId: owner.id });
    } else {
      assert.equal(revoked.value, true);
      assert.equal(created.reason?.status, 404);
      assert.equal(created.reason?.code, 'NOT_FOUND');
      const rows = await db.query('SELECT id FROM tasks WHERE title = $1', [title]);
      assert.deepEqual(rows.rows, []);
    }
  }
}

async function ensureProjectEditor(store, db, project, owner, worker) {
  const member = await db.query('SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, worker.id]);
  if (member.rows.length) return store.updateMember(owner.id, project.id, worker.id, { role: 'editor' });
  return store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
}

/** Check project editor writes against role demotion to viewer in both orders. */
async function assertProjectWriteDemotionOrders({ store, db, project, owner, worker, applicationName, queue }) {
  for (const writeFirst of [true, false]) {
    await ensureProjectEditor(store, db, project, owner, worker);
    const description = `Project description race ${writeFirst}`;
    const beforeProject = await db.query('SELECT * FROM projects WHERE id = $1', [project.id]);
    const beforeHistory = await db.query('SELECT * FROM project_history WHERE project_id = $1 ORDER BY rev', [project.id]);
    const write = () => store.updateProject(worker.id, project.id, { description }, `race-project-write-${writeFirst}`);
    const demote = () => store.updateMember(owner.id, project.id, worker.id, { role: 'viewer' });
    const results = await queue(db, project.id, applicationName, writeFirst ? [write, demote] : [demote, write]);
    const changed = results[writeFirst ? 0 : 1];
    const demoted = results[writeFirst ? 1 : 0];
    assert.equal(demoted.status, 'fulfilled');
    assert.equal(demoted.value?.role, 'viewer');
    assert.equal(changed.status, writeFirst ? 'fulfilled' : 'rejected');
    if (writeFirst) assert.equal(changed.value?.description, description);
    else {
      assert.equal(changed.reason.status, 403);
      assert.equal(changed.reason.code, 'PROJECT_FORBIDDEN');
    }
    const afterProject = await db.query('SELECT * FROM projects WHERE id = $1', [project.id]);
    const afterHistory = await db.query('SELECT * FROM project_history WHERE project_id = $1 ORDER BY rev', [project.id]);
    if (writeFirst) assert.equal(afterHistory.rows.length, beforeHistory.rows.length + 1);
    else {
      assert.deepEqual(afterProject.rows, beforeProject.rows);
      assert.deepEqual(afterHistory.rows, beforeHistory.rows);
    }
  }
  await store.removeMember(owner.id, project.id, worker.id);
}

/** Check task-owner writes against account deactivation in both orders. */
async function assertTaskWriteDeactivationOrders({ store, db, project, owner, worker, applicationName, queue, queueTaskLifecycleLock }) {
  for (const writeFirst of [true, false]) {
    await store.addMember(owner.id, project.id, { username: worker.username, role: 'editor' });
    await store.updateMember(owner.id, project.id, worker.id, { role: 'owner' });
    const task = await store.createTask(worker.id, { title: `Deactivation write ${writeFirst}`, projectId: project.id });
    const write = () => store.updateTask(worker.id, task.id, { title: 'Updated before deactivation' });
    const deactivate = () => store.setUserActive(worker.id, false);
    const before = await captureTaskRows(db, task.id);
    const results = await queue(db, project.id, applicationName, writeFirst ? [write, deactivate] : [deactivate, write]);
    assert.equal(results.every((result) => result.status === 'fulfilled'), true);
    assert.equal(results[writeFirst ? 1 : 0].value?.is_active, false);
    assert.equal(results[writeFirst ? 0 : 1].value?.title ?? null, writeFirst ? 'Updated before deactivation' : null);
    const after = await captureTaskRows(db, task.id);
    if (writeFirst) assert.equal(after.history.length, before.history.length + 1);
    else assert.deepEqual(after, before);
    await store.setUserActive(worker.id, true);
    await store.updateTask(worker.id, task.id, { ownerId: owner.id });
    await store.updateMember(owner.id, project.id, worker.id, { role: 'editor' });
    await store.removeMember(owner.id, project.id, worker.id);
  }
  await assertPersonalTaskDeactivationOrders({ store, db, worker, applicationName });
  await deactivationRaces.assertProtectedMutationDeactivationOrders({
    store, db, project, owner, worker, applicationName, queueTaskLifecycleLock,
  });
}

async function assertPersonalTaskDeactivationOrders({ store, db, worker, applicationName }) {
  for (const writeFirst of [true, false]) {
    const task = await store.createTask(worker.id, { title: `Personal deactivation ${writeFirst}` });
    const write = () => store.updateTask(worker.id, task.id, { title: 'Updated before deactivation' });
    const deactivate = () => store.setUserActive(worker.id, false);
    const before = await captureTaskRows(db, task.id);
    const results = await queueUnderUserRowLock(db, worker.id, applicationName, writeFirst ? [write, deactivate] : [deactivate, write]);
    assert.equal(results.every((result) => result.status === 'fulfilled'), true);
    assert.equal(results[writeFirst ? 1 : 0].value?.is_active, false);
    assert.equal(results[writeFirst ? 0 : 1].value?.title ?? null, writeFirst ? 'Updated before deactivation' : null);
    const after = await captureTaskRows(db, task.id);
    if (writeFirst) assert.equal(after.history.length, before.history.length + 1);
    else assert.deepEqual(after, before);
    await store.setUserActive(worker.id, true);
  }
  await assertPersonalTaskDeleteDeactivationOrders({ store, db, worker, applicationName });
}

async function assertPersonalTaskDeleteDeactivationOrders({ store, db, worker, applicationName }) {
  for (const deleteFirst of [true, false]) {
    const task = await store.createTask(worker.id, { title: `Personal delete ${deleteFirst}` });
    const before = await captureTaskRows(db, task.id);
    const remove = () => store.deleteTask(worker.id, task.id);
    const deactivate = () => store.setUserActive(worker.id, false);
    const results = await queueUnderUserRowLock(db, worker.id, applicationName,
      deleteFirst ? [remove, deactivate] : [deactivate, remove]);
    const deletion = results[deleteFirst ? 0 : 1];
    const disabled = results[deleteFirst ? 1 : 0];
    assert.equal(disabled.value?.is_active, false);
    assert.equal(deletion.value, deleteFirst);
    const after = await captureTaskRows(db, task.id);
    if (deleteFirst) {
      assert.deepEqual(after.tasks, []);
      assert.equal(after.history.length, before.history.length + 1);
      assert.equal(after.history.at(-1).action, 'delete');
    } else assert.deepEqual(after, before);
    await store.setUserActive(worker.id, true);
  }
}

module.exports = {
  assertProjectPageOrderRevocation,
  assertSubtaskOrderRevocation,
  assertWorkLogUpdateRevocation,
  assertTaskFieldUpdateRevocation,
  assertProjectWriteDemotionOrders,
  assertTaskWriteDeactivationOrders,
};
