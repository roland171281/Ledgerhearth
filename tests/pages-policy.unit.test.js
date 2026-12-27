'use strict';

/** Direct policy wiring checks for project page repository reads and writes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPagesRepo } = require('../server/repositories/pages-repo');

test('pages repository requires the complete shared project policy', () => {
  for (const access of [
    { lockProjectTx() {}, projectMembershipPredicate() {} },
    { authorize() {}, projectMembershipPredicate() {} },
    { authorize() {}, lockProjectTx() {} },
  ]) {
    assert.throws(() => createPagesRepo({}, { table: 'pages', ownerColumn: 'project_id', access }), TypeError);
  }
});

test('pages repository authorizes reads and writes after locking with named project actions', async () => {
  const calls = [];
  const db = {
    async transaction(fn) { return fn(this); },
    async query(sql) {
      if (sql.includes('COALESCE(MAX(position)')) return { rows: [{ next: 0 }] };
      return { rows: [] };
    },
  };
  const access = {
    async authorize(_q, request) { calls.push(request); return true; },
    async lockProjectTx(_tx, projectId) { calls.push(['lock', projectId]); },
    projectMembershipPredicate() { return 'TRUE'; },
  };
  const repo = createPagesRepo(db, { table: 'pages', ownerColumn: 'project_id', access });

  await repo.listPages('reader', 'project');
  await repo.createPage('editor', 'project', { title: 'Page' });
  assert.deepEqual(calls, [
    { userId: 'reader', action: 'project.pages.read', resource: { type: 'project', id: 'project' } },
    { userId: 'editor', action: 'project.pages.read', resource: { type: 'project', id: 'project' } },
    { userId: 'editor', action: 'project.pages.write', resource: { type: 'project', id: 'project' } },
    ['lock', 'project'],
    { userId: 'editor', action: 'project.pages.read', resource: { type: 'project', id: 'project' } },
    { userId: 'editor', action: 'project.pages.write', resource: { type: 'project', id: 'project' } },
  ]);
});
