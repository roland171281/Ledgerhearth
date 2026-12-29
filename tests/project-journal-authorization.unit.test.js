'use strict';

/** Focused authorization checks for project comments and history. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectJournalRepo } = require('../server/repositories/project-journal-repo');

test('project journal repository rejects missing policy dependencies', () => {
  assert.throws(() => createProjectJournalRepo({}), TypeError);
  assert.throws(() => createProjectJournalRepo({}, { policy: { authorize() {} } }), TypeError);
  assert.throws(() => createProjectJournalRepo({}, { policy: { authorize() {}, lockProjectTx() {} } }), TypeError);
});

test('project history denial returns no rows and stops before reading history', async () => {
  let historyQueries = 0;
  const calls = [];
  const db = {
    async transaction(run) { return run(this); },
    async query() { historyQueries += 1; calls.push('history'); return { rows: [] }; },
  };
  const repo = createProjectJournalRepo(db, { policy: {
    async lockProjectTx() { calls.push('lock'); },
    projectMembershipPredicate() { return 'shared-membership-predicate'; },
    async authorize(_tx, request) { calls.push(request.action); return false; },
  } });

  assert.equal(await repo.getProjectHistory('outsider', 'p1'), null);
  assert.equal(historyQueries, 0);
  assert.deepEqual(calls, ['lock', 'project.read']);
});

test('project comment mutation returns 403 only after readable-parent authorization', async () => {
  const calls = [];
  const db = {
    async transaction(run) { return run(this); },
    async query(sql) {
      calls.push(sql);
      if (sql.startsWith('SELECT project_id FROM project_comments')) return { rows: [{ project_id: 'p1' }] };
      if (sql.startsWith('SELECT project_id, user_id FROM project_comments')) {
        return { rows: [{ project_id: 'p1', user_id: 'author' }] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const policyCalls = [];
  const repo = createProjectJournalRepo(db, { policy: {
    async lockProjectTx() { calls.push('lock'); },
    projectMembershipPredicate() { return 'shared-membership-predicate'; },
    async authorize(_tx, request) {
      policyCalls.push(request.action);
      return request.action === 'project.read';
    },
  } });

  await assert.rejects(() => repo.updateProjectComment('viewer', 'pc1', { text: 'Change' }), (error) => {
    assert.equal(error.status, 403);
    assert.equal(error.code, 'FORBIDDEN');
    return true;
  });
  assert.deepEqual(calls, ['SELECT project_id FROM project_comments WHERE id = $1', 'lock',
    'SELECT project_id, user_id FROM project_comments WHERE id = $1 FOR UPDATE']);
  assert.deepEqual(policyCalls, ['project.read']);

  policyCalls.length = 0;
  await assert.rejects(() => repo.updateProjectComment('author', 'pc1', { text: 'Change' }), (error) => {
    assert.equal(error.status, 403);
    assert.equal(error.code, 'FORBIDDEN');
    return true;
  });
  assert.deepEqual(policyCalls, ['project.read', 'project.comment.update']);
});

test('project comments expose edit capability only to their author with current write access', async () => {
  let listSql = '';
  const db = { async query(sql) { listSql = sql; return { rows: [
    { id: 'pc-own', project_id: 'p1', user_id: 'u1', text: 'Own', created_at: 'now' },
    { id: 'pc-other', project_id: 'p1', user_id: 'u2', text: 'Other', created_at: 'then' },
  ] }; } };
  const repo = createProjectJournalRepo(db, { policy: {
    async lockProjectTx() {},
    projectMembershipPredicate(projectAlias, idColumn) {
      assert.deepEqual([projectAlias, idColumn], ['pc', 'project_id']);
      return 'shared-membership-predicate';
    },
    async authorize(_tx, request) { return request.userId === 'u1' && request.resource.id === 'p1'; },
  } });

  assert.deepEqual(await repo.listProjectComments('u1'), [
    { id: 'pc-own', projectId: 'p1', text: 'Own', createdAt: 'now', canEdit: true },
    { id: 'pc-other', projectId: 'p1', text: 'Other', createdAt: 'then', canEdit: false },
  ]);
  assert.match(listSql, /shared-membership-predicate/);
});
