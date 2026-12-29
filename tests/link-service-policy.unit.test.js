'use strict';

/** Direct policy dispatch checks for typed link target reads. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLinkService } = require('../server/services/link-service');

test('link service requires centralized read authorization', () => {
  assert.throws(() => createLinkService({}, {}), TypeError);
});

test('link targets dispatch exact task, project, and page read actions', async () => {
  const requests = [];
  const db = { async query(sql) {
    if (sql.includes('FROM tasks t')) return { rows: [{ id: 't1', title: 'Task', project_id: 'p1', project_name: 'Project', content: '' }] };
    if (sql.includes('FROM project_pages pp')) return { rows: [{ id: 'page1', title: 'Page', project_id: 'p2', project_name: 'Other project', content: '' }] };
    return { rows: [{ id: 'p1', title: 'Project', project_id: 'p1', project_name: 'Project', content: '' }] };
  } };
  const access = { async authorize(_q, request) { requests.push(request); return true; } };
  const links = createLinkService(db, { access });

  await links.resolveLinkTarget('reader', 'task', 't1');
  await links.resolveLinkTarget('reader', 'project', 'p1');
  await links.resolveLinkTarget('reader', 'project_page', 'page1');
  assert.equal((await links.resolveLinkTargetFor(db, 'reader', 'task', 't1')).id, 't1');
  assert.deepEqual(requests, [
    { userId: 'reader', action: 'task.read', resource: { type: 'task', id: 't1' } },
    { userId: 'reader', action: 'project.read', resource: { type: 'project', id: 'p1' } },
    { userId: 'reader', action: 'project.read', resource: { type: 'project', id: 'p1' } },
    { userId: 'reader', action: 'project.read', resource: { type: 'project', id: 'p2' } },
    { userId: 'reader', action: 'task.read', resource: { type: 'task', id: 't1' } },
    { userId: 'reader', action: 'project.read', resource: { type: 'project', id: 'p1' } },
  ]);
});
