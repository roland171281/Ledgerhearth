'use strict';

/** Project assignment and restore fallback authorization tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectRepo } = require('../server/repositories/project-repo');
const { createProjectAccess } = require('../server/services/project-access');

test('project restore assignment detaches only on expected project errors', async () => {
  let projectRow = null;
  let queryFailure = null;
  const db = { async query(sql) {
    if (queryFailure) throw queryFailure;
    if (sql.includes('SELECT role FROM project_members')) {
      return { rows: projectRow ? [{ role: projectRow.role }] : [] };
    }
    if (sql === 'SELECT status FROM projects WHERE id = $1') {
      return { rows: projectRow ? [{ status: projectRow.status }] : [] };
    }
    return { rows: projectRow ? [{ id: 'p1' }] : [] };
  } };
  const repo = createProjectRepo(db, { access: createProjectAccess(db) });

  assert.equal(await repo.assignableProjectId(db, 'u1', 'missing'), null);
  projectRow = { status: 'archived', role: 'owner' };
  assert.equal(await repo.assignableProjectId(db, 'u1', 'archived'), null);
  projectRow = { status: 'active', role: 'viewer' };
  assert.equal(await repo.roleInTx(db, 'u1', 'viewer'), 'viewer');
  assert.equal(await repo.assignableProjectId(db, 'u1', 'viewer'), null);
  queryFailure = new Error('database unavailable');
  await assert.rejects(() => repo.assignableProjectId(db, 'u1', 'p1'), queryFailure);
});

test('project assignment uses named read and edit actions after locking the destination', async () => {
  const calls = [];
  let allowed = true;
  const db = { async query(sql) { calls.push(sql); return { rows: [{ status: 'active' }] }; } };
  const access = {
    async lockProjectTx() { calls.push('lock'); },
    async authorize(_q, request) { calls.push(request); return allowed || request.action === 'project.read'; },
    projectCapabilities() { return {}; }, async roleFor() { return null; }, async membersFor() { return []; },
  };
  const repo = createProjectRepo(db, { access });

  assert.equal(await repo.assertAssignable(db, 'u1', 'p1'), 'p1');
  assert.deepEqual(calls, ['lock',
    { userId: 'u1', action: 'project.read', resource: { type: 'project', id: 'p1' } },
    { userId: 'u1', action: 'project.editTasks', resource: { type: 'project', id: 'p1' } },
    'SELECT status FROM projects WHERE id = $1']);
  calls.length = 0;
  allowed = false;
  await assert.rejects(() => repo.assertAssignable(db, 'u1', 'p1'), (error) => {
    assert.equal(error.status, 403);
    assert.equal(error.code, 'PROJECT_FORBIDDEN');
    return true;
  });
  assert.deepEqual(calls, ['lock',
    { userId: 'u1', action: 'project.read', resource: { type: 'project', id: 'p1' } },
    { userId: 'u1', action: 'project.editTasks', resource: { type: 'project', id: 'p1' } }]);
});

test('owner project fields use project.manage under the project lock', async () => {
  const calls = [];
  const db = {
    async transaction(fn) { return fn(this); },
    async query(sql) { calls.push(sql); return { rows: [] }; },
  };
  const access = {
    async lockProjectTx() { calls.push('lock'); },
    async authorize(_q, request) { calls.push(request); return request.action === 'project.read'; },
    projectCapabilities() { return {}; }, async roleFor() { return null; }, async membersFor() { return []; },
  };
  const repo = createProjectRepo(db, { access });
  await assert.rejects(() => repo.updateProject('viewer', 'p1', { name: 'Denied' }), {
    status: 403, code: 'PROJECT_FORBIDDEN',
  });
  assert.deepEqual(calls, ['lock',
    { userId: 'viewer', action: 'project.read', resource: { type: 'project', id: 'p1' } },
    { userId: 'viewer', action: 'project.manage', resource: { type: 'project', id: 'p1' } }]);
});

test('project member management uses project.manage after readability', async () => {
  const calls = [];
  const db = {
    async transaction(fn) { return fn(this); },
    async query(sql) { calls.push(sql); return { rows: [] }; },
  };
  const access = {
    async lockProjectTx() { calls.push('lock'); },
    async authorize(_q, request) { calls.push(request); return request.action === 'project.read'; },
    projectCapabilities() { return {}; }, async roleFor() { return null; }, async membersFor() { return []; },
  };
  const repo = createProjectRepo(db, { access });
  await assert.rejects(() => repo.listShareCandidates('viewer', 'p1'), {
    status: 403, code: 'PROJECT_FORBIDDEN',
  });
  assert.deepEqual(calls, ['lock',
    { userId: 'viewer', action: 'project.read', resource: { type: 'project', id: 'p1' } },
    { userId: 'viewer', action: 'project.manage', resource: { type: 'project', id: 'p1' } }]);
});

test('project member listing uses the shared project read policy', async () => {
  const calls = [];
  const members = [{ id: 'u2', role: 'editor' }];
  let allowed = true;
  const access = {
    async authorize(db, input) { calls.push(input); return allowed; },
    async membersFor() { return members; },
    async lockProjectTx() {}, projectCapabilities() {}, async roleFor() {},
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
