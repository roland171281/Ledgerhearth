'use strict';

/** Project assignment and restore fallback authorization tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectRepo } = require('../server/repositories/project-repo');
const { createProjectAccess } = require('../server/services/project-access');

test('project restore assignment detaches only on expected project errors', async () => {
  let projectRow = null;
  let queryFailure = null;
  const db = { async query() {
    if (queryFailure) throw queryFailure;
    return { rows: projectRow ? [projectRow] : [] };
  } };
  const repo = createProjectRepo(db, { access: createProjectAccess(db) });

  assert.equal(await repo.assignableProjectId(db, 'u1', 'missing'), null);
  projectRow = { status: 'archived', role: 'owner' };
  assert.equal(await repo.assignableProjectId(db, 'u1', 'archived'), null);
  projectRow = { status: 'active', role: 'viewer' };
  assert.equal(await repo.assignableProjectId(db, 'u1', 'viewer'), null);
  queryFailure = new Error('database unavailable');
  await assert.rejects(() => repo.assignableProjectId(db, 'u1', 'p1'), queryFailure);
});

test('project assignment uses shared project edit capability for destination roles', async () => {
  let projectRow = null;
  const db = { async query() { return { rows: projectRow ? [projectRow] : [] }; } };
  const repo = createProjectRepo(db, { access: createProjectAccess(db) });

  for (const role of ['owner', 'editor']) {
    projectRow = { status: 'active', role };
    assert.equal(await repo.assertAssignable(db, 'u1', 'p1'), 'p1');
  }
  projectRow = { status: 'active', role: 'viewer' };
  await assert.rejects(() => repo.assertAssignable(db, 'u1', 'p1'), (error) => {
    assert.equal(error.status, 403);
    assert.equal(error.code, 'PROJECT_FORBIDDEN');
    return true;
  });
  projectRow = null;
  await assert.rejects(() => repo.assertAssignable(db, 'u1', 'p1'), (error) => error.status === 404);
});

test('project member listing uses the shared project read policy', async () => {
  const calls = [];
  const members = [{ id: 'u2', role: 'editor' }];
  let allowed = true;
  const access = {
    async authorize(db, input) { calls.push(input); return allowed; },
    async membersFor() { return members; },
  };
  const repo = createProjectRepo({}, { access });

  assert.equal(await repo.listMembers('reader', 'project'), members);
  assert.deepEqual(calls, [{
    userId: 'reader', action: 'project.read', resource: { type: 'project', id: 'project' },
  }]);
  allowed = false;
  assert.equal(await repo.listMembers('outsider', 'project'), null);
  assert.equal(calls[1].userId, 'outsider');
});
