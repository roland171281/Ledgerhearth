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
