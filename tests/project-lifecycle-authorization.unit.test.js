'use strict';

/** Project lifecycle policy and lock-order checks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectRepo } = require('../server/repositories/project-repo');
const { createProjectAccess } = require('../server/services/project-access');

test('Project lifecycle policy hides inaccessible projects, denies viewers, and locks first', async () => {
  const events = [];
  const writes = [];
  let role = null;
  let actorActive = true;
  const db = {
    async transaction(fn) { return fn(this); },
    async query(sql) {
      if (/^(INSERT|UPDATE|DELETE)\b/.test(sql.trim())) writes.push(sql);
      if (sql.startsWith('SELECT is_active, deleted_at')) return { rows: actorActive ? [{ is_active: true }] : [] };
      return { rows: [] };
    },
  };
  const base = createProjectAccess(db);
  const access = {
    ...base,
    async roleFor(_tx, _userId, projectId) { events.push(['role', projectId]); return role; },
    async lockProjectTx(_tx, projectId) { events.push(['lock', projectId]); },
  };
  const repo = createProjectRepo(db, { access });
  const actions = [repo.completeProject, repo.reopenProject, repo.archiveProject, repo.deleteProject];
  for (const action of actions) {
    role = null;
    events.length = 0;
    await assert.rejects(() => action.call(repo, 'u1', 'p1'), { status: 404, code: 'NOT_FOUND' });
    assert.deepEqual(events, [['lock', 'p1'], ['role', 'p1']]);
    role = 'viewer';
    await assert.rejects(() => action.call(repo, 'u1', 'p1'), { status: 403, code: 'PROJECT_FORBIDDEN' });
  }
  actorActive = false;
  role = 'owner';
  await assert.rejects(() => repo.completeProject('u1', 'p1'), { status: 401, code: 'USER_INACTIVE' });
  assert.deepEqual(writes, [], 'denied and inactive lifecycle calls do not mutate project data');
});
