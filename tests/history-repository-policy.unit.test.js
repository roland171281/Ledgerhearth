'use strict';

/** History repository tests for mandatory shared project visibility. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHistoryRepo } = require('../server/repositories/history-repo');

test('history repository requires and uses shared project visibility policy', async () => {
  assert.throws(() => createHistoryRepo({ query() {} }), TypeError);
  assert.throws(() => createHistoryRepo({ query() {} }, { access: { projectIdsFor() {} } }), TypeError);
  assert.throws(() => createHistoryRepo({ query() {} }, {
    access: { authorize() {}, projectIdsFor() {} },
  }), TypeError);
  const taskHistory = [
    { id: 'hidden', task_id: 'task', user_id: 'reader', rev: 2, changes: { projectId: { old: null, new: 'hidden-project' } }, snapshot: { projectId: 'hidden-project' } },
    { id: 'visible', task_id: 'task', user_id: 'reader', rev: 1, changes: { projectId: { old: null, new: 'visible-project' } }, snapshot: { projectId: 'visible-project' } },
  ];
  const db = {
    async query() { return { rows: taskHistory }; },
    async transaction(run) { return run(this); },
  };
  const calls = [];
  const repo = createHistoryRepo(db, { access: {
    async lockTaskAccessTx(q, taskId) { calls.push(['lock', q, taskId]); },
    async authorize(q, request) { calls.push(['authorize', q, request]); return true; },
    async projectIdsFor(q, userId) {
      calls.push(['projects', q, userId]);
      return ['visible-project'];
    },
  } });

  const history = await repo.getTaskHistory('reader', 'task');
  assert.deepEqual(calls, [
    ['lock', db, 'task'],
    ['authorize', db, { userId: 'reader', action: 'task.history.read', resource: { type: 'task', id: 'task' } }],
    ['projects', db, 'reader'],
  ]);
  assert.equal(history[0].snapshot.projectId, null);
  assert.equal(history[0].changes.projectId.new, null);
  assert.equal(history[1].snapshot.projectId, 'visible-project');
});

test('task history repository conceals direct store reads without task access', async () => {
  const queries = [];
  const db = {
    async query(sql) { queries.push(sql); return { rows: [] }; },
    async transaction(run) { return run(this); },
  };
  const repo = createHistoryRepo(db, { access: {
    async lockTaskAccessTx() {},
    async authorize(_q, request) {
      assert.equal(request.action, 'task.history.read');
      return false;
    },
    async projectIdsFor() { return []; },
  } });

  await assert.rejects(() => repo.getTaskHistory('outsider', 'private-task'), {
    status: 404, code: 'NOT_FOUND',
  });
  assert.deepEqual(queries, []);
});
