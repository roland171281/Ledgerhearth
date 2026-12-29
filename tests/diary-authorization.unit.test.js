'use strict';

/** Work-log action selection tests for the centralized diary policy. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDiaryRepo } = require('../server/repositories/diary-repo');

function makeDiaryRepo(existing, allowed = true) {
  const actions = [];
  const events = [];
  const writes = [];
  const historyWrites = [];
  let lookupParams;
  const db = { transaction: (callback) => callback({
    query: async (sql, params) => {
      if (sql.includes('SELECT 1 FROM work_logs')) {
        events.push('worklog-lookup');
        lookupParams = params;
        return { rows: existing ? [{ '?column?': 1 }] : [] };
      }
      if (sql.includes('SELECT title FROM tasks')) return { rows: [{ title: 'Task title' }] };
      writes.push({ sql, params });
      return { rows: [], rowCount: 1 };
    },
  }) };
  const history = {
    buildTaskSnapshotTx: async () => ({ workDays: {}, workHours: {} }),
    recordHistoryTx: async () => { historyWrites.push('recorded'); },
  };
  const policy = { lockProjectTx: async () => {}, authorize: async (_tx, request) => {
    events.push(request.action);
    actions.push(request.action);
    return allowed;
  } };
  const repo = createDiaryRepo(db, { history, policy,
    lockTaskAccessTx: async () => { events.push('task-lock'); } });
  return { repo, actions, events, writes, historyWrites, getLookupParams: () => lookupParams };
}

test('diary repository distinguishes work-log create from update policy actions', async () => {
  for (const [existing, expected] of [[false, 'worklog.create'], [true, 'worklog.update']]) {
    const { repo, actions, events, writes, getLookupParams } = makeDiaryRepo(existing);
    await repo.setWorkLog('actor', 'task', '2026-12-27', 1.5);
    assert.deepEqual(actions, [expected]);
    assert.deepEqual(events, ['task-lock', 'worklog-lookup', expected]);
    assert.deepEqual(getLookupParams(), ['actor', 'task', '2026-12-27']);
    assert.equal(writes.some((entry) => entry.sql.includes('INSERT INTO work_logs')), true);
    assert.deepEqual(writes.find((entry) => entry.sql.includes('INSERT INTO work_logs')).params,
      ['actor', 'task', '2026-12-27', 1.5, 'Task title']);
  }
});

test('diary repository stops before writing when either work-log action is denied', async () => {
  for (const [existing, expected] of [[false, 'worklog.create'], [true, 'worklog.update']]) {
    const { repo, actions, events, writes, historyWrites } = makeDiaryRepo(existing, false);
    assert.equal(await repo.setWorkLog('actor', 'task', '2026-12-27', 1.5), null);
    assert.deepEqual(actions, [expected]);
    assert.deepEqual(events, ['task-lock', 'worklog-lookup', expected]);
    assert.equal(writes.some((entry) => entry.sql.includes('INSERT INTO work_logs')), false);
    assert.equal(historyWrites.length, 0);
  }
});

test('diary repository authorizes and scopes a work-log delete to the actor', async () => {
  const { repo, actions, writes, historyWrites } = makeDiaryRepo(true);
  assert.equal(await repo.deleteWorkLog('actor', 'task', '2026-12-27'), true);
  assert.deepEqual(actions, ['worklog.delete']);
  assert.deepEqual(writes.find((entry) => entry.sql.startsWith('DELETE FROM work_logs')).params,
    ['actor', 'task', '2026-12-27']);
  assert.equal(historyWrites.length, 1);
});

test('diary repository does not delete or record history when work-log deletion is denied', async () => {
  const { repo, actions, writes, historyWrites } = makeDiaryRepo(true, false);
  assert.equal(await repo.deleteWorkLog('actor', 'task', '2026-12-27'), false);
  assert.deepEqual(actions, ['worklog.delete']);
  assert.equal(writes.some((entry) => entry.sql.startsWith('DELETE FROM work_logs')), false);
  assert.equal(historyWrites.length, 0);
});
