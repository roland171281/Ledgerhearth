'use strict';

/** Task-scoped PostgreSQL account deactivation race cases. */
const assert = require('node:assert/strict');
const { assertMutationOrder, assertDeniedValue, assertDeniedHttp, ensureEditor } = require('./authorization-postgres-deactivation-race-utils');

async function captureTaskRows(db, taskId) {
  const task = await db.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
  const state = { tasks: task.rows };
  for (const [name, table, order] of [
    ['subtasks', 'subtasks', 'id'], ['comments', 'comments', 'id'],
    ['labels', 'task_labels', 'name'], ['workLogs', 'work_logs', 'user_id, work_date'],
    ['history', 'task_history', 'history_seq'], ['attachments', 'attachments', 'id'],
  ]) {
    state[name] = (await db.query(`SELECT * FROM ${table} WHERE task_id = $1 ORDER BY ${order}`, [taskId])).rows;
  }
  state.links = (await db.query("SELECT * FROM links WHERE from_type = 'task' AND from_id = $1 ORDER BY id", [taskId])).rows;
  return state;
}

async function captureProjectTaskRows(db, projectId) {
  const tasks = await db.query('SELECT * FROM tasks WHERE project_id = $1 ORDER BY id', [projectId]);
  const ids = tasks.rows.map((row) => row.id);
  const state = { tasks: tasks.rows };
  for (const [name, table, order] of [
    ['history', 'task_history', 'history_seq'], ['labels', 'task_labels', 'name'],
    ['subtasks', 'subtasks', 'id'], ['comments', 'comments', 'id'],
    ['workLogs', 'work_logs', 'user_id, work_date'], ['attachments', 'attachments', 'id'],
  ]) {
    state[name] = (await db.query(`SELECT * FROM ${table} WHERE task_id = ANY($1::text[]) ORDER BY ${order}`, [ids])).rows;
  }
  state.links = (await db.query("SELECT * FROM links WHERE from_type = 'task' AND from_id = ANY($1::text[]) ORDER BY id", [ids])).rows;
  return state;
}

async function taskRace(input, kind, writeFirst) {
  const { store, db, project, owner, worker, applicationName } = input;
  await ensureEditor(store, db, owner, project, worker);
  if (kind === 'create') {
    const title = `Deactivation task create ${writeFirst}`;
    await assertMutationOrder({ store, db, worker, applicationName,
      snapshot: () => captureProjectTaskRows(db, project.id),
      write: () => store.createTask(worker.id, { title, projectId: project.id }), writeFirst,
      label: 'task create',
      assertAllowed: (value, before, after) => {
        assert.ok(value?.id);
        assert.equal(after.tasks.length, before.tasks.length + 1);
        const created = after.tasks.find((item) => item.id === value.id);
        assert.equal(created?.title, title);
        assert.equal(created?.user_id, worker.id);
        assert.equal(created?.project_id, project.id);
        assert.deepEqual(after.tasks.filter((item) => item.id !== value.id), before.tasks);
        const createdHistory = after.history.filter((item) => item.task_id === value.id);
        assert.equal(createdHistory.length, 1);
        assert.equal(createdHistory[0].action, 'create');
        assert.deepEqual(after.history.filter((item) => item.task_id !== value.id), before.history);
        for (const name of ['labels', 'subtasks', 'comments', 'workLogs', 'attachments', 'links']) {
          assert.deepEqual(after[name], before[name]);
        }
      },
      assertDenied: (result) => assertDeniedHttp(result, 404, 'NOT_FOUND', 'task create is concealed after deactivation'),
    });
    const created = await db.query('SELECT id FROM tasks WHERE title = $1', [title]);
    if (created.rows[0]) await store.updateTask(owner.id, created.rows[0].id, { ownerId: owner.id });
    return;
  }
  const taskOwner = ['restore', 'delete', 'transfer'].includes(kind) ? worker : owner;
  const task = await store.createTask(taskOwner.id, { title: `Deactivation ${kind} ${writeFirst}`, projectId: project.id });
  let write;
  let initialTask;
  if (kind === 'restore') {
    initialTask = (await db.query('SELECT * FROM tasks WHERE id = $1', [task.id])).rows[0];
    await store.updateTask(owner.id, task.id, { title: 'Changed before restore' });
    const historyId = (await db.query('SELECT id FROM task_history WHERE task_id = $1 ORDER BY history_seq LIMIT 1', [task.id])).rows[0].id;
    write = () => store.restoreTaskRevision(worker.id, task.id, { historyId });
  } else if (kind === 'delete') write = () => store.deleteTask(worker.id, task.id, 'race-test');
  else if (kind === 'transfer') write = () => store.updateTask(worker.id, task.id, { ownerId: owner.id });
  else if (kind.startsWith('worklog')) {
    const date = '2026-12-29';
    if (kind !== 'worklog-create') await store.setWorkLog(worker.id, task.id, date, 1, 'race-test');
    write = kind === 'worklog-delete'
      ? () => store.deleteWorkLog(worker.id, task.id, date, 'race-test')
      : () => store.setWorkLog(worker.id, task.id, date, 2, 'race-test');
  } else if (kind.startsWith('comment')) {
    const comment = await store.addComment(worker.id, task.id, { text: 'before' });
    write = kind === 'comment-create'
      ? () => store.addComment(worker.id, task.id, { text: 'created' })
      : kind === 'comment-update'
        ? () => store.updateComment(worker.id, comment.id, { text: 'after' })
        : () => store.deleteComment(worker.id, comment.id);
  } else if (kind.startsWith('subtask')) {
    if (kind === 'subtask-reorder') {
      const children = await Promise.all(['A', 'B'].map((title) => store.addSubtask(worker.id, task.id, { title })));
      write = () => store.reorderSubtasks(worker.id, task.id, children.map((item) => item.id).reverse());
    } else {
    const child = await store.addSubtask(worker.id, task.id, { title: 'before' });
    write = kind === 'subtask-create'
      ? () => store.addSubtask(worker.id, task.id, { title: 'created' })
      : kind === 'subtask-update'
        ? () => store.updateSubtask(worker.id, child.id, { title: 'after' })
        : () => store.deleteSubtask(worker.id, child.id);
    }
  } else {
    write = () => store.saveAttachment(worker.id, {
      filename: 'deactivation-task.png', mime: 'image/png', buffer: Buffer.from('task'),
      projectId: project.id, taskId: task.id,
    });
  }
  await assertMutationOrder({ store, db, worker, applicationName, snapshot: () => captureTaskRows(db, task.id), write, writeFirst,
    label: `task ${kind}`,
    assertAllowed: (value, before, after) => assertTaskWrite(kind, value, before, after, task, owner, worker, initialTask),
    assertDenied: (result) => assertTaskDenial(kind, result),
  });
  const live = await db.query('SELECT owner_id, user_id FROM tasks WHERE id = $1', [task.id]);
  if (live.rows[0] && (live.rows[0].owner_id || live.rows[0].user_id) === worker.id) {
    await store.updateTask(owner.id, task.id, { ownerId: owner.id });
  }
}

function assertTaskWrite(kind, value, before, after, task, owner, worker, initialTask) {
  if (kind === 'restore') {
    assert.equal(value?.title, task.title);
    assert.deepEqual(after.tasks[0], { ...initialTask, updated_at: after.tasks[0].updated_at });
    assert.equal(after.history.length, before.history.length + 1, `${kind} records task history`);
    assert.equal(after.history.at(-1).action, 'restore');
    assertUnchangedChildren(before, after, false);
  } else if (kind === 'delete') {
    assert.equal(value, true);
    assert.deepEqual(after.tasks, []);
    assert.equal(after.history.length, before.history.length + 1, `${kind} records task history`);
    assert.equal(after.history.at(-1).action, 'delete');
  } else if (kind === 'transfer') {
    assert.deepEqual(after.tasks[0], { ...before.tasks[0], owner_id: owner.id, updated_at: after.tasks[0].updated_at });
    assert.equal(value?.id, task.id);
    assertUnchangedChildren(before, after);
  } else if (kind.startsWith('worklog')) {
    const row = after.workLogs.find((item) => item.user_id === worker.id);
    if (kind === 'worklog-delete') {
      assert.equal(value, true);
      assert.equal(after.workLogs.length, before.workLogs.length - 1);
    } else {
      assert.equal(value?.taskId, task.id);
      assert.equal(value.hours, 2);
      assert.ok(row);
      assert.equal(Number(row.hours), 2);
    }
    assert.equal(after.history.length, before.history.length + 1);
  } else if (kind.startsWith('comment')) {
    if (kind === 'comment-delete') {
      assert.equal(value, true);
      assert.equal(after.comments.length, before.comments.length - 1);
    } else {
      assert.equal(value?.text, kind === 'comment-update' ? 'after' : 'created');
      assert.ok(after.comments.some((item) => item.user_id === worker.id && item.text === value.text));
    }
  } else if (kind.startsWith('subtask')) {
    if (kind === 'subtask-delete') {
      assert.equal(value, true);
      assert.equal(after.subtasks.length, before.subtasks.length - 1);
    } else if (kind === 'subtask-reorder') {
      assert.equal(value, true);
      assert.deepEqual(after.subtasks.slice().sort((a, b) => a.position - b.position).map((item) => item.title), ['B', 'A']);
    } else {
      assert.equal(value?.title, kind === 'subtask-update' ? 'after' : 'created');
      assert.ok(after.subtasks.some((item) => item.title === value.title));
    }
    if (kind !== 'subtask-reorder') assert.equal(after.history.length, before.history.length + 1, `${kind} records task history`);
  } else {
    assert.ok(value?.id);
    const attachment = after.attachments.find((item) => item.id === value.id);
    assert.ok(attachment);
    assert.equal(attachment.user_id, worker.id);
    assert.equal(attachment.task_id, task.id);
    assert.equal(attachment.filename, 'deactivation-task.png');
    assert.equal(attachment.scope_type, 'task');
    assert.equal(attachment.mime, 'image/png');
    assert.deepEqual(Buffer.from(attachment.data), Buffer.from('task'));
  }
}

function assertTaskDenial(kind, result) {
  if (kind === 'delete' || kind === 'worklog-delete' || kind === 'comment-delete' || kind === 'subtask-delete' || kind === 'subtask-reorder') {
    return assertDeniedValue(result, false, `task ${kind} is denied without a write`);
  }
  if (kind === 'task-attachment') return assertDeniedHttp(result, 404, 'NOT_FOUND', 'task attachment denial is concealed');
  return assertDeniedValue(result, null, `task ${kind} returns null after deactivation`);
}

async function assertRestoreTransferOrders({ store, db, project, owner, worker, applicationName, queueTaskLifecycleLock }) {
  await ensureEditor(store, db, owner, project, worker);
  for (const restoreFirst of [true, false]) {
    const task = await store.createTask(worker.id, { title: `Restore transfer ${restoreFirst}`, projectId: project.id });
    const initialTask = (await db.query('SELECT * FROM tasks WHERE id = $1', [task.id])).rows[0];
    const historyId = (await db.query('SELECT id FROM task_history WHERE task_id = $1 ORDER BY history_seq LIMIT 1', [task.id])).rows[0].id;
    await store.updateTask(owner.id, task.id, { title: 'Changed by project owner' });
    const before = await captureTaskRows(db, task.id);
    const restore = () => store.restoreTaskRevision(worker.id, task.id, { historyId });
    const transfer = () => store.updateTask(worker.id, task.id, { ownerId: owner.id });
    const results = await queueTaskLifecycleLock(db, task.id, applicationName,
      restoreFirst ? [restore, transfer] : [transfer, restore]);
    assert.equal(results.every((result) => result.status === 'fulfilled'), true);
    const restored = results[restoreFirst ? 0 : 1];
    assert.equal(restored.value?.title ?? null, restoreFirst ? `Restore transfer ${restoreFirst}` : null);
    const after = await captureTaskRows(db, task.id);
    if (restoreFirst) {
      const currentTask = after.tasks[0];
      assert.deepEqual(currentTask, { ...initialTask, owner_id: owner.id, updated_at: currentTask.updated_at });
      assert.equal(after.history.length, before.history.length + 1);
      assertUnchangedChildren(before, after, false);
    }
    else {
      assert.deepEqual(after.tasks[0], { ...before.tasks[0], owner_id: owner.id, updated_at: after.tasks[0].updated_at });
      assert.deepEqual(after.history, before.history);
      assertUnchangedChildren(before, after);
    }
  }
}

function assertUnchangedChildren(before, after, includeHistory = true) {
  const names = ['subtasks', 'comments', 'labels', 'workLogs', 'attachments', 'links'];
  if (includeHistory) names.push('history');
  for (const name of names) {
    assert.deepEqual(after[name], before[name]);
  }
}

async function runTaskDeactivationRaces(input) {
  await assertRestoreTransferOrders(input);
  for (const kind of ['create', 'restore', 'delete', 'transfer', 'worklog-create', 'worklog-update', 'worklog-delete',
    'comment-create', 'comment-update', 'comment-delete', 'subtask-create', 'subtask-update', 'subtask-delete',
    'subtask-reorder', 'task-attachment']) {
    for (const writeFirst of [true, false]) await taskRace(input, kind, writeFirst);
  }
}

module.exports = { runTaskDeactivationRaces };
