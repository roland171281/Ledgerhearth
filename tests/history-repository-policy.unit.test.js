'use strict';

/** History repository tests for mandatory shared project visibility. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHistoryRepo } = require('../server/repositories/history-repo');

test('history repository requires and uses shared project visibility policy', async () => {
  assert.throws(() => createHistoryRepo({ query() {} }), TypeError);
  const taskHistory = [
    { id: 'hidden', task_id: 'task', user_id: 'reader', rev: 2, changes: { projectId: { old: null, new: 'hidden-project' } }, snapshot: { projectId: 'hidden-project' } },
    { id: 'visible', task_id: 'task', user_id: 'reader', rev: 1, changes: { projectId: { old: null, new: 'visible-project' } }, snapshot: { projectId: 'visible-project' } },
  ];
  const db = { async query() { return { rows: taskHistory }; } };
  const calls = [];
  const repo = createHistoryRepo(db, { access: { async projectIdsFor(q, userId) {
    calls.push([q, userId]);
    return ['visible-project'];
  } } });

  const history = await repo.getTaskHistory('reader', 'task');
  assert.deepEqual(calls, [[db, 'reader']]);
  assert.equal(history[0].snapshot.projectId, null);
  assert.equal(history[0].changes.projectId.new, null);
  assert.equal(history[1].snapshot.projectId, 'visible-project');
});
