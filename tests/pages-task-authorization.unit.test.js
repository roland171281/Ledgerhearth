'use strict';

/** Direct page and task repository authorization regression tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPagesRepo } = require('../server/repositories/pages-repo');
const { createTaskRepo } = require('../server/repositories/task-repo');
const { runTaskRepoInit01 } = require('../server/repositories/task-repo/task-repo-init-01');
const { createProjectAccess } = require('../server/services/project-access');
const taskPolicy = createProjectAccess({});
const taskVisibilityPredicate = taskPolicy.taskVisibilityPredicate;
const projectMembershipPredicate = taskPolicy.projectMembershipPredicate;

function makeProjects(overrides = {}) {
  return {
    async assertAssignable(_q, _userId, projectId) { return projectId || null; },
    async assignableProjectId(_q, _userId, projectId) { return projectId || null; },
    ...overrides,
  };
}

test('task repository requires assignment guards and task access locking policy', () => {
  const dependencies = { history: {}, tags: {}, access: taskPolicy };
  assert.throws(() => createTaskRepo({}, { ...dependencies, projects: {} }), TypeError);
  assert.throws(() => createTaskRepo({}, { ...dependencies, projects: { assertAssignable() {} } }), TypeError);
  assert.throws(() => createTaskRepo({}, { ...dependencies, projects: { assignableProjectId() {} } }), TypeError);
  assert.throws(() => createTaskRepo({}, { ...dependencies, projects: makeProjects(), access: {} }), TypeError);
  assert.throws(() => createTaskRepo({}, { ...dependencies, projects: makeProjects(), access: { ...taskPolicy, authorize: undefined } }), TypeError);
  assert.throws(() => createTaskRepo({}, {
    ...dependencies, projects: makeProjects(), access: { taskVisibilityPredicate },
  }), TypeError);
  assert.throws(() => createTaskRepo({}, {
    ...dependencies, projects: makeProjects(), access: { taskVisibilityPredicate, lockTaskProjectTx() {} },
  }), TypeError);
  assert.throws(() => createTaskRepo({}, {
    ...dependencies, projects: makeProjects(), access: { taskVisibilityPredicate, projectMembershipPredicate, lockTaskProjectTx() {} },
  }), TypeError);
});

test('task state uses the shared project membership predicate for comments', async () => {
  const queries = [];
  const db = { async query(sql, params) { queries.push({ sql, params }); return { rows: [] }; } };
  const access = {
    taskVisibilityPredicate,
    projectMembershipPredicate(alias, column) { return `shared_membership(${alias}.${column})`; },
    async lockTaskProjectTx() {},
    async lockTaskAccessTx() {},
    authorize: taskPolicy.authorize,
  };
  const projects = makeProjects({ async listProjects() {
    return [{ id: 'p1', role: 'owner', capabilities: { readPages: true } }];
  } });
  const repo = createTaskRepo(db, { history: {}, tags: {}, projects, access });

  await repo.getState('reader');
  const comments = queries.find(({ sql }) => sql.includes('FROM project_comments pc'));
  assert.match(comments.sql, /WHERE shared_membership\(pc\.project_id\)/);
  assert.deepEqual(comments.params, ['reader']);
});

test('task repository init delegates both project assignment guards', async () => {
  const calls = [];
  const context = { projects: {
    async assertAssignable(...args) { calls.push(['assert', ...args]); return 'checked'; },
    async assignableProjectId(...args) { calls.push(['restore', ...args]); return 'visible'; },
  } };
  runTaskRepoInit01(context);

  assert.equal(await context.assertAssignable('tx', 'u1', 'p1'), 'checked');
  assert.equal(await context.assignableProjectId('tx', 'u1', 'p2'), 'visible');
  assert.deepEqual(calls, [['assert', 'tx', 'u1', 'p1'], ['restore', 'tx', 'u1', 'p2']]);
});

test('pages repositories cover document format conflicts, fallback conversion and DB races', async () => {
  assert.throws(() => createPagesRepo({}, {
    table: 'pages', ownerColumn: 'owner_id', resolveAccess() {}, lockWrite() {},
  }), /shared project membership policy/);
  let page = null;
  let insertError = null;
  let throwFalsyError = false;
  let deleteCount = 1;
  let access = { read: true, write: true };
  let pageMembership = true;
  const bulkPageReads = [];
  const pagePolicy = { projectMembershipPredicate(alias, column) {
    return `membership(${alias}.${column})`;
  } };
  let vanishAfterUpdate = false;
  let lockMutation = null;
  const mutations = [];
  const positionWrites = [];
  const db = {
    async transaction(fn) { return fn(this); },
    async query(sql, params = []) {
      if (/^(INSERT|UPDATE|DELETE)\b/.test(sql.trim())) mutations.push({ sql, params });
      if (sql.startsWith('SELECT') && sql.includes('FROM pages WHERE id = $1')) return { rows: page?.id === params[0] ? [page] : [] };
      if (sql.startsWith('SELECT') && sql.includes('FROM pages WHERE owner_id = $1')) {
        return { rows: page?.owner_id === params[0] ? [page] : [] };
      }
      if (sql.startsWith('SELECT') && sql.includes('FROM pages pp\n         WHERE owner_id = ANY')) {
        bulkPageReads.push({ sql, params });
        return { rows: pageMembership && params[1]?.includes?.(page?.owner_id) ? [page] : [] };
      }
      if (sql.includes('SELECT id, title FROM pages')) return { rows: page ? [{ id: page.id, title: page.title }] : [] };
      if (sql.includes('SELECT COALESCE(MAX(position)')) return { rows: [{ next: 0 }] };
      if (sql.startsWith('INSERT INTO pages')) {
        if (throwFalsyError) throw null;
        if (insertError) throw insertError;
        page = { id: params[0], owner_id: params[1], title: params[2], content: params[3], content_format: params[4], content_doc: params[5] ? JSON.parse(params[5]) : null, revision: 1, position: params[6] };
        return { rows: [] };
      }
      if (sql.startsWith('UPDATE pages')) {
        if (sql.includes('position = $')) {
          positionWrites.push({ sql, params });
          if (page) page.position = sql.includes('updated_by = $1') ? params.at(-2) : params[0];
          return { rows: [] };
        }
        if (vanishAfterUpdate) page = null;
        if (page) {
          page.content_format = params[1];
          page.content_doc = params[2] ? JSON.parse(params[2]) : null;
          page.content = params[3];
          page.revision += 1;
        }
        return { rows: [] };
      }
      if (sql.startsWith('DELETE FROM pages')) return { rowCount: deleteCount, rows: [] };
      return { rows: [] };
    },
  };
  const repo = createPagesRepo(db, {
    table: 'pages', ownerColumn: 'owner_id', access: pagePolicy, resolveAccess: async () => access,
    lockWrite: async () => { if (lockMutation) page = lockMutation(page); },
  });

  await assert.rejects(() => repo.createPage('u1', 'u1', { contentFormat: 'html', doc: { version: 1, blocks: [] } }), { status: 400 });
  const empty = await repo.createPage('u1', 'u1', { contentFormat: 'blocks' });
  assert.equal(empty.contentFormat, 'blocks');
  page = { ...page, content_format: 'blocks', content_doc: null };
  const recovered = await repo.updatePage('u1', page.id, { title: 'Recovered' });
  assert.equal(recovered.contentFormat, 'blocks');

  page = { id: 'legacy', owner_id: 'u1', title: 'Legacy', content: '<p>Legacy</p>', content_format: 'html', content_doc: null, revision: 1, position: 0 };
  await assert.rejects(() => repo.updatePage('u1', 'legacy', { contentFormat: 'blocks', content: '<p>Bad</p>' }), { status: 400 });
  await assert.rejects(() => repo.updatePage('u1', 'legacy', { doc: { version: 1, blocks: [] }, content: '<p>Bad</p>' }), { status: 400 });
  const converted = await repo.updatePage('u1', 'legacy', { contentFormat: 'blocks' });
  assert.equal(converted.contentFormat, 'blocks');
  const invalidPosition = await repo.updatePage('u1', 'legacy', { position: 'invalid' });
  assert.equal(invalidPosition.position, 0);
  assert.equal(positionWrites.at(-1).params.at(-2), 0);
  const validPosition = await repo.updatePage('u1', 'legacy', { position: 4 });
  assert.equal(validPosition.position, 4);
  assert.equal(positionWrites.at(-1).params.at(-2), 4);
  page = { ...page, content_format: 'blocks', content_doc: null };
  await assert.rejects(() => repo.updatePage('u1', 'legacy', { content: '<p>Bad</p>' }), { status: 400 });
  await assert.rejects(() => repo.updatePage('u1', 'legacy', { contentFormat: 'html' }), { status: 400 });

  insertError = { code: '23503', message: 'foreign key constraint' };
  await assert.rejects(() => repo.createPage('u1', 'u1', { title: 'Race' }), { status: 404 });
  insertError = { message: 'foreign key constraint' };
  await assert.rejects(() => repo.createPage('u1', 'u1', { title: 'Race by text' }), { status: 404 });
  insertError = null;
  throwFalsyError = true;
  await assert.rejects(() => repo.createPage('u1', 'u1', { title: 'Falsy database error' }));
  throwFalsyError = false;
  insertError = { code: 'XX000', message: 'database unavailable' };
  await assert.rejects(() => repo.createPage('u1', 'u1', { title: 'Failure' }), (err) => err.message === 'database unavailable');
  insertError = { code: 'XX000', message: '' };
  await assert.rejects(() => repo.createPage('u1', 'u1', { title: 'Empty database message' }));
  insertError = null;
  page = { id: 'legacy', owner_id: 'u1', title: 'Legacy', content: '<p>Legacy</p>', content_format: 'html', content_doc: null, revision: 1, position: 0 };
  deleteCount = 0;
  assert.equal(await repo.deletePage('u1', 'missing'), false);
  assert.equal(await repo.deletePage('u1', 'legacy'), false);
  await assert.rejects(() => repo.reorderPages('u1', 'u1', 'legacy'), { status: 400 });
  assert.deepEqual(await repo.listPagesForOwnerIds(db, 'reader', []), []);
  assert.deepEqual(await repo.listPagesForOwnerIds(db, 'reader', null), []);
  await repo.updatePage('u1', 'missing', { title: 'missing' }).then(
    () => assert.fail('missing page should be rejected'),
    (err) => assert.equal(err.status, 404)
  );
  assert.deepEqual((await repo.reorderPages('u1', 'u1', [])).map((item) => item.id), ['legacy']);
  assert.deepEqual(positionWrites.at(-1).params, [0, 'u1', 'legacy', 'u1']);
  const writesBeforeInvalidOrder = positionWrites.length;
  await assert.rejects(
    () => repo.reorderPages('u1', 'u1', ['legacy', 'legacy', 'unknown']),
    { status: 400, code: 'VALIDATION_ERROR' }
  );
  assert.equal(positionWrites.length, writesBeforeInvalidOrder);
  page = { id: 'legacy', owner_id: null, title: '', content: '', content_format: 'html', content_doc: null, revision: 0, position: 0 };
  await assert.rejects(() => repo.getPage('u1', 'missing'), { status: 404 });
  assert.equal((await repo.getPage('u1', 'legacy')).ownerId, null);
  vanishAfterUpdate = true;
  assert.equal(await repo.updatePage('u1', 'legacy', { title: 'Raced delete' }), null);
  vanishAfterUpdate = false;
  page = { id: 'legacy', owner_id: 'u1', title: 'Legacy', content: '<p>Legacy</p>', content_format: 'html', content_doc: null, revision: 1, position: 0 };
  lockMutation = () => null;
  await assert.rejects(() => repo.updatePage('u1', 'legacy', { title: 'Deleted while waiting' }), { status: 404 });
  page = { id: 'legacy', owner_id: 'u1', title: 'Legacy', content: '<p>Legacy</p>', content_format: 'html', content_doc: null, revision: 1, position: 0 };
  assert.equal(await repo.deletePage('u1', 'legacy'), false);
  lockMutation = (row) => ({ ...row, owner_id: 'other' });
  await assert.rejects(() => repo.updatePage('u1', 'legacy', { title: 'Moved while waiting' }), { status: 404 });
  page = { id: 'legacy', owner_id: 'u1', title: 'Legacy', content: '<p>Legacy</p>', content_format: 'html', content_doc: null, revision: 1, position: 0 };
  assert.equal(await repo.deletePage('u1', 'legacy'), false);
  lockMutation = null;
  page = { id: 'legacy', owner_id: 'u1', title: 'Legacy', content: '<p>Legacy</p>', content_format: 'html', content_doc: null, revision: 1, position: 0 };
  access = { read: false, write: false };
  await assert.rejects(() => repo.listPages('u1', 'u1'), { status: 404 });
  await assert.rejects(() => repo.getPage('u1', 'legacy'), { status: 404 });
  access = null;
  await assert.rejects(() => repo.listPages('u1', 'u1'), { status: 404 });

  access = { read: true, write: true };
  page = { ...page, owner_id: 'u1' };
  assert.equal((await repo.listPagesForOwnerIds(db, 'reader', ['u1'])).length, 1);
  assert.match(bulkPageReads.at(-1).sql, /membership\(pp\.owner_id\)/);
  assert.deepEqual(bulkPageReads.at(-1).params, ['reader', ['u1']]);
  pageMembership = false;
  assert.equal((await repo.listPagesForOwnerIds(db, 'reader', ['u1'])).length, 0);
  pageMembership = true;
  access = { read: true, write: false };
  mutations.length = 0;
  await assert.rejects(() => repo.createPage('u1', 'u1', { title: 'Denied' }), { status: 403 });
  assert.deepEqual(mutations, [], 'a denied page create must not issue an insert');
  access = { read: true, write: true };
  let changes = 0;
  const tracked = createPagesRepo(db, {
    table: 'pages', ownerColumn: 'owner_id', access: pagePolicy, resolveAccess: async () => access,
    lockWrite: async () => {},
    onChange: async () => { changes += 1; },
    links: { async syncSource() {}, async cleanupObject() {} },
  });
  page = null;
  const emptyTitle = await tracked.createPage('u1', 'u1', { title: '' });
  assert.equal(emptyTitle.title, '');
  await tracked.reorderPages('u1', 'u1', []);
  deleteCount = 1;
  assert.equal(await tracked.deletePage('u1', emptyTitle.id), true);
  assert.equal(changes, 3);
});

test('task repository denies transfer when the transfer capability is absent', async () => {
  let canTransfer = false;
  let canDelete = true;
  let snapshot = { id: 't1', title: 'Task' };
  let deleteCount = 0;
  let taskRow = { user_id: 'u1', owner_id: 'u1', project_id: null };
  const mutations = [];
  const taskWrites = [];
  const relatedWrites = [];
  const historyWrites = [];
  const cleanupWrites = [];
  const db = { async transaction(fn) { return fn(this); }, async query(sql, params = []) {
    if (/^(INSERT|UPDATE|DELETE)\b/.test(sql.trim())) mutations.push(sql);
    if (/^(INSERT|UPDATE|DELETE)\b/.test(sql.trim()) && !sql.includes('task_lifecycle_locks')) {
      relatedWrites.push({ sql, params });
    }
    if (/^(INSERT INTO tasks|UPDATE tasks)\b/.test(sql.trim())) taskWrites.push({ sql, params });
    if (sql.includes('FROM projects p')) return { rows: [{ eligible: 1 }] };
    return sql.startsWith('DELETE FROM tasks') ? { rows: [], rowCount: deleteCount } : { rows: [] };
  } };
  const history = {
    async buildTaskSnapshotTx() { return snapshot; },
    async recordHistoryTx() { historyWrites.push('record'); },
  };
  const access = {
    taskVisibilityPredicate,
    projectMembershipPredicate,
    async lockTaskProjectTx() {},
    async lockTaskAccessTx() {},
    async canEditTask() { return true; },
    async canTransferTask() { return canTransfer; },
    async authorize() { return canTransfer; },
    async canDeleteTask() { return canDelete; },
    async taskRow() { return taskRow; },
  };
  const tags = {
    async replaceTaskLabels(tx, taskId, labels) {
      for (const name of labels) await tx.query('INSERT INTO task_labels (task_id, name) VALUES ($1, $2)', [taskId, name]);
      return labels;
    },
  };
  const projects = makeProjects({ async listProjects() { return []; } });
  const repo = createTaskRepo(db, {
    history,
    tags,
    projects,
    access,
  });
  mutations.length = 0;
  await assert.rejects(() => repo.updateTask('u1', 't1', { ownerId: 'u2' }), { status: 403 });
  assert.equal(mutations.some((sql) => sql.startsWith('UPDATE tasks')), false,
    'a denied owner transfer must not update the task');
  const linkedRepo = createTaskRepo(db, {
    history, tags, projects, access: { ...access, async canTransferTask() { return true; }, async authorize() { return true; } },
    links: { async syncSource() {}, async cleanupObject() { cleanupWrites.push('cleanup'); } },
  });
  assert.equal(await linkedRepo.createTask('u1', {
    id: 't2', list: 'done', done: true, createdAt: 'created', completedAt: 'done', prevList: 'inbox',
    title: 'Task', waitingFor: 'person', due: '2026-12-24', note: 'note', priority: 2, tags: ['tag', 'skip'],
    subtasks: [{ id: 's1', title: 'Sub', done: true, note: 'n' }, { title: '' }],
    comments: [{ text: '' }, { text: '  ' }, { id: 'c1', text: 'hello', createdAt: 'created' }, { text: 'auto id' }],
    workDays: ['2026-12-24', '2026-12-25', 'not-a-date'], workHours: { '2026-12-24': 2 },
  }), null);
  const createdTask = taskWrites.find((write) => write.sql.startsWith('INSERT INTO tasks'));
  assert.equal(createdTask.params[0], 't2');
  assert.equal(createdTask.params[3], 'done');
  assert.equal(createdTask.params[4], true);
  assert.equal(createdTask.params[6], 'done');
  assert.deepEqual(
    relatedWrites.filter((write) => write.sql.startsWith('INSERT INTO task_labels')).map((write) => write.params[1]),
    ['tag', 'skip']
  );
  assert.equal(relatedWrites.filter((write) => write.sql.startsWith('INSERT INTO subtasks')).length, 2);
  assert.equal(relatedWrites.filter((write) => write.sql.startsWith('INSERT INTO comments')).length, 2);
  assert.equal(relatedWrites.filter((write) => write.sql.startsWith('INSERT INTO work_logs')).length, 2);
  assert.equal(await linkedRepo.createTask('u1', { list: 'working', prevList: '', workDays: [], workHours: null }), null);
  assert.equal(await linkedRepo.createTask('u1', { list: 'working' }), null);
  assert.equal(await linkedRepo.createTask('u1', { done: true }), null);
  await assert.rejects(() => linkedRepo.updateTask('u1', 't1', { list: 'invalid' }), { status: 400 });
  await linkedRepo.updateTask('u1', 't1', { completedAt: '2026-12-24' });
  assert.equal(taskWrites.at(-1).sql.includes('completed_at = $1'), true);
  assert.equal(taskWrites.at(-1).params[0], '2026-12-24');
  await linkedRepo.updateTask('u1', 't1', { completedAt: '' });
  assert.equal(taskWrites.at(-1).sql.includes('completed_at = $1'), true);
  assert.equal(taskWrites.at(-1).params[0], null, 'empty completion date clears completed_at');
  assert.equal(await linkedRepo.getTaskById('u1', 'missing'), null);
  await assert.rejects(() => linkedRepo.updateTask('u1', 't1', { ownerId: 'u2' }), { status: 400 });
  assert.equal(await linkedRepo.updateTask('u1', 't1', { title: 'Changed', tags: ['tag'], note: 'new' }), null);
  taskRow = { user_id: 'u1', owner_id: null, project_id: null };
  await linkedRepo.updateTask('u1', 't1', { tags: ['tag'] });
  taskRow = { user_id: 'u1', owner_id: 'u1', project_id: 'p1' };
  assert.equal(await linkedRepo.updateTask('u1', 't1', { ownerId: null }), null);
  assert.equal(taskWrites.at(-1).params[0], null, 'clearing a project task owner resets it to its creator');
  const priorWrites = relatedWrites.length;
  assert.deepEqual(await linkedRepo.updateTask('u1', 't1', { ownerId: 'u2' }), { id: 't1', ownerId: 'u2', ok: true });
  assert.equal(taskWrites.at(-1).params[0], 'u2');
  snapshot = null;
  assert.equal(await linkedRepo.updateTask('u1', 't1', { title: 'ignored' }), null);
  snapshot = { id: 't1' };
  mutations.length = 0;
  historyWrites.length = 0;
  cleanupWrites.length = 0;
  assert.equal(await linkedRepo.deleteTask('u1', 't1'), false);
  assert.equal(mutations.some((sql) => sql.startsWith('DELETE FROM tasks')), true, 'delete rowCount is checked after the delete attempt');
  assert.deepEqual(historyWrites, []);
  assert.deepEqual(cleanupWrites, []);
  canDelete = false;
  deleteCount = 1;
  mutations.length = 0;
  assert.equal(await linkedRepo.deleteTask('u1', 't1'), false);
  assert.equal(mutations.some((sql) => sql.startsWith('DELETE FROM tasks')), false,
    'a denied delete must not delete the task row');
  canDelete = true;
  snapshot = null;
  mutations.length = 0;
  historyWrites.length = 0;
  cleanupWrites.length = 0;
  assert.equal(await linkedRepo.deleteTask('u1', 't1'), false);
  assert.equal(mutations.some((sql) => sql.startsWith('DELETE FROM tasks')), false,
    'missing snapshots must not delete the task row');
  assert.deepEqual(historyWrites, []);
  assert.deepEqual(cleanupWrites, []);
  snapshot = { id: 't1' };
  assert.equal(await linkedRepo.deleteTask('u1', 't1'), true);
});

test('task writes recheck access after acquiring the lifecycle lock', async () => {
  let canDelete = true;
  let canEdit = true;
  const calls = [];
  const db = { async transaction(fn) { return fn(this); }, async query(sql) {
    calls.push(sql);
    if (sql.includes('FOR UPDATE')) { canDelete = false; canEdit = false; }
    return { rows: [], rowCount: 0 };
  } };
  const repo = createTaskRepo(db, {
    history: { async buildTaskSnapshotTx() { throw new Error('denied deletion must not snapshot'); } },
    tags: {}, projects: makeProjects(),
    access: {
      taskVisibilityPredicate,
      projectMembershipPredicate,
      async lockTaskProjectTx() {},
      async lockTaskAccessTx(tx, taskId) {
        await tx.query('SELECT task_id FROM task_lifecycle_locks WHERE task_id = $1 FOR UPDATE', [taskId]);
      },
      async canDeleteTask() { calls.push('authorization'); return canDelete; },
      async canEditTask() { calls.push('authorization'); return canEdit; },
      async authorize() { return false; },
    },
  });

  assert.equal(await repo.deleteTask('u1', 't1'), false);
  assert.equal(calls.findIndex((call) => call.includes('FOR UPDATE')) < calls.indexOf('authorization'), true);
  assert.equal(calls.some((call) => call.startsWith('DELETE FROM tasks')), false);
  calls.length = 0;
  assert.equal(await repo.updateTask('u1', 't1', { title: 'Denied after lock' }), null);
  assert.equal(calls.findIndex((call) => call.includes('FOR UPDATE')) < calls.indexOf('authorization'), true);
  assert.equal(calls.some((call) => call.startsWith('UPDATE tasks')), false);
});
