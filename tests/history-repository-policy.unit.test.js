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
  assert.throws(() => createHistoryRepo({ query() {} }, {
    access: { authorize() {}, projectIdsFor() {}, lockTaskAccessTx() {} },
    links: { resolveLinkTarget() {} },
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
  }, links: { async resolveLinkTargetFor() { return null; } } });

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
  }, links: { async resolveLinkTargetFor() { return null; } } });

  await assert.rejects(() => repo.getTaskHistory('outsider', 'private-task'), {
    status: 404, code: 'NOT_FOUND',
  });
  assert.deepEqual(queries, []);
});

test('history and trash redact hidden typed-link targets but retain labels', async () => {
  const note = '<p class="keep"><strong>Before</strong>' +
    '<a class="typed" href="#page-pg_secret" data-page-id="pg_secret" title="keep > safe">private <em>page</em></a>' +
    '<a href="#task-t_visible" data-task-id="t_visible">visible task</a>' +
    '<a href="https://example.com" rel="noreferrer">external</a>' +
    '<a href="https://example.com/?a=1&amp;token=abc" rel="noreferrer">query link</a>' +
    '<a href="https://example.com" data-page-id="pg_secret">external conflict</a>' +
    '<a data-page-id="pg_secret">missing href</a>' +
    '<a href="#task-t_visible" data-page-id="pg_secret">mismatched target</a>' +
    '<a href="#page-pg_secret" href="https://example.com">duplicate href</a>' +
    '<a href="#page-bad%20id" data-page-id="bad-id">invalid typed target</a>' +
    '<a href="&#35page-pg_secret">semicolonless numeric entity</a>' +
    '<a href="&num;page-pg_secret">named entity</a>' +
    '<a href="&Tab;#page-pg_secret">leading whitespace entity</a>' +
    '<a href="#pa&#9;ge-pg_secret">embedded whitespace entity</a>' +
    '<a href="&#1;#page-pg_secret">leading control entity</a>' +
    '<span data-legacy="yes">after</span></p>';
  const subtaskNote = '<a href="#project-p_secret" data-project-id="p_secret">subtask target</a>';
  const row = {
    id: 'history-1', task_id: 'task-1', user_id: 'reader', rev: 1,
    changed_at: '2026-12-28T00:00:00.000Z', actor: 'owner', action: 'delete',
    changes: {
      note: { old: note, new: note },
      subtasks: {
        old: [{ id: 's1', title: 'old', done: false, note: subtaskNote }],
        new: [{ id: 's1', title: 'new', done: false, note: subtaskNote }],
      },
    },
    snapshot: { projectId: 'private-project', note, ownerId: 'reader',
      subtasks: [{ id: 's1', title: 'nested', done: false, note: subtaskNote }] },
    trash_restore_eligible: true, history_seq: 1,
  };
  const db = {
    async query() { return { rows: [row] }; },
    async transaction(run) { return run(this); },
  };
  const repo = createHistoryRepo(db, {
    access: {
      async lockTaskAccessTx() {},
      async authorize() { return true; },
      async projectIdsFor() { return []; },
    },
    links: { async resolveLinkTargetFor(_q, _userId, type) { return type === 'task' ? { id: 't_visible' } : null; } },
  });

  const history = await repo.getTaskHistory('reader', 'task-1');
  const trash = await repo.listDeletedTasks('reader');
  const projectedNotes = [history[0].snapshot.note, history[0].changes.note.old,
    history[0].changes.note.new, history[0].snapshot.subtasks[0].note,
    history[0].changes.subtasks.old[0].note, history[0].changes.subtasks.new[0].note,
    trash[0].snapshot.note, trash[0].snapshot.subtasks[0].note];
  for (const projected of projectedNotes) {
    assert.doesNotMatch(projected, /p_secret|data-project-id|href="#project-/);
  }
  for (const projected of [...projectedNotes.slice(0, 3), projectedNotes[6]]) {
    assert.match(projected, /private <em>page<\/em>/);
    assert.doesNotMatch(projected, /pg_secret|data-page-id|href="#page-/);
    assert.match(projected, /href="#task-t_visible" data-task-id="t_visible"/);
    assert.match(projected, /href="https:\/\/example.com" rel="noreferrer">external<\/a>/);
    assert.match(projected, /external conflict<\/a><a>missing href<\/a>/);
    assert.match(projected, /mismatched target<\/a><a>duplicate href<\/a>/);
    assert.match(projected, /semicolonless numeric entity<\/a>/);
    assert.match(projected, /named entity<\/a>/);
    assert.match(projected, /leading whitespace entity<\/a>/);
    assert.match(projected, /embedded whitespace entity<\/a>/);
    assert.match(projected, /leading control entity<\/a>/);
    assert.ok(projected.includes('href="https://example.com/?a=1&amp;token=abc"'));
    assert.doesNotMatch(projected, /data-page-id="bad-id"|href="#page-bad/);
    assert.match(projected, /<p class="keep"><strong>Before<\/strong><a class="typed" title="keep > safe">private <em>page<\/em><\/a>/);
    assert.match(projected, /<span data-legacy="yes">after<\/span><\/p>$/);
  }
  for (const projected of [...projectedNotes.slice(3, 6), projectedNotes[7]]) {
    assert.match(projected, /subtask target/);
  }
});
