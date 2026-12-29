'use strict';

/** Project-scoped PostgreSQL account deactivation race cases. */
const assert = require('node:assert/strict');
const { assertMutationOrder, assertDeniedValue, assertDeniedHttp, ensureEditor, captureProjectRows } = require('./authorization-postgres-deactivation-race-utils');

async function projectRace(input, kind, writeFirst) {
  const { store, db, project, owner, worker, applicationName } = input;
  await ensureEditor(store, db, owner, project, worker);
  let write;
  let first;
  let second;
  if (kind.startsWith('page')) {
    first = await store.createProjectPage(worker.id, project.id, { title: 'Deactivation page A' });
    second = await store.createProjectPage(worker.id, project.id, { title: 'Deactivation page B' });
    write = kind === 'page-create'
      ? () => store.createProjectPage(worker.id, project.id, { title: `Deactivation page ${writeFirst}` })
      : kind === 'page-update'
        ? () => store.updateProjectPage(worker.id, first.id, { title: 'Updated page' })
        : kind === 'page-delete'
          ? () => store.deleteProjectPage(worker.id, first.id)
          : () => store.reorderProjectPages(worker.id, project.id, [second.id, first.id]);
  } else if (kind.startsWith('project-comment')) {
    const comment = await store.addProjectComment(worker.id, project.id, { text: 'before' });
    write = kind === 'project-comment-create'
      ? () => store.addProjectComment(worker.id, project.id, { text: 'created' })
      : kind === 'project-comment-update'
        ? () => store.updateProjectComment(worker.id, comment.id, { text: 'after' })
        : () => store.deleteProjectComment(worker.id, comment.id);
  } else if (kind === 'project-description') {
    write = () => store.updateProject(worker.id, project.id, { description: `Deactivation ${writeFirst}` }, 'race-test');
  } else {
    write = () => store.saveAttachment(worker.id, {
      filename: `deactivation-project-${writeFirst}.png`, mime: 'image/png',
      buffer: Buffer.from('project'), projectId: project.id,
    });
  }
  await assertMutationOrder({ store, db, worker, applicationName, snapshot: () => captureProjectRows(db, project.id), write, writeFirst,
    label: `project ${kind}`,
    assertAllowed: (value, before, after) => assertProjectWrite(kind, value, before, after, writeFirst, { worker, first, second }),
    assertDenied: (result) => assertProjectDenial(kind, result),
  });
}

function assertProjectWrite(kind, value, before, after, writeFirst, { worker, first, second }) {
  if (kind.startsWith('page')) {
    if (kind === 'page-delete') {
      assert.equal(value, true);
      assert.equal(after.pages.length, before.pages.length - 1);
    } else if (kind === 'page-reorder') {
      assert.ok(Array.isArray(value));
      assert.ok(after.pages.find((page) => page.id === second.id).position < after.pages.find((page) => page.id === first.id).position);
    } else {
      const expected = kind === 'page-update' ? 'Updated page' : `Deactivation page ${writeFirst}`;
      assert.equal(value?.title, expected);
      assert.ok(after.pages.some((page) => page.id === value.id && page.title === expected));
    }
  } else if (kind.startsWith('project-comment')) {
    if (kind === 'project-comment-delete') {
      assert.equal(value, true);
      assert.equal(after.comments.length, before.comments.length - 1);
    } else {
      const expected = kind === 'project-comment-update' ? 'after' : 'created';
      assert.equal(value?.text, expected);
      assert.ok(after.comments.some((comment) => comment.id === value.id && comment.text === expected));
    }
  } else if (kind === 'project-description') {
    assert.equal(after.project[0].description, `Deactivation ${writeFirst}`);
    assert.notEqual(after.project[0].description, before.project[0].description);
  } else {
    assert.ok(value?.id);
    const attachment = after.attachments.find((item) => item.id === value.id);
    assert.ok(attachment);
    assert.equal(attachment.user_id, worker.id);
    assert.equal(attachment.project_id, after.project[0].id);
    assert.equal(attachment.filename, `deactivation-project-${writeFirst}.png`);
    assert.equal(attachment.scope_type, 'project');
    assert.equal(attachment.mime, 'image/png');
    assert.deepEqual(Buffer.from(attachment.data), Buffer.from('project'));
  }
}

function assertProjectDenial(kind, result) {
  if (kind.startsWith('page')) return assertDeniedHttp(result, 404, 'NOT_FOUND', `project ${kind} is concealed after deactivation`);
  if (kind === 'project-attachment') return assertDeniedHttp(result, 404, 'NOT_FOUND', 'project attachment denial is concealed');
  if (kind === 'project-comment-delete') return assertDeniedValue(result, false, 'project comment delete is denied without a write');
  return assertDeniedValue(result, null, `project ${kind} returns null after deactivation`);
}

async function runProjectDeactivationRaces(input) {
  for (const kind of ['page-create', 'page-update', 'page-delete', 'page-reorder', 'project-comment-create',
    'project-comment-update', 'project-comment-delete', 'project-description', 'project-attachment']) {
    for (const writeFirst of [true, false]) await projectRace(input, kind, writeFirst);
  }
  const { store, db, project, owner, worker, applicationName } = input;
  await ensureEditor(store, db, owner, project, worker);
  for (const updateFirst of [true, false]) {
    const extra = await store.addExtra(worker.id, '2026-12-29', { title: `Association ${updateFirst}`, hours: 1 });
    const write = () => store.updateExtra(worker.id, extra.id, { projectId: project.id, title: 'Associated', hours: 2 });
    const snapshot = async () => (await db.query('SELECT * FROM day_extras WHERE id = $1', [extra.id])).rows;
    await assertMutationOrder({ store, db, worker, applicationName, snapshot, write, writeFirst: updateFirst,
      label: 'project-time association',
      assertAllowed: (value, before, after) => {
        assert.equal(value?.id, extra.id);
        assert.equal(value?.projectId, project.id);
        assert.equal(value?.title, 'Associated');
        assert.equal(value?.hours, 2);
        assert.equal(after[0].project_id, project.id);
        assert.equal(after[0].title, 'Associated');
        assert.equal(Number(after[0].hours), 2);
      },
      assertDenied: (result) => assertDeniedValue(result, null, 'project-time association is denied after deactivation'),
    });
  }
}

module.exports = { runProjectDeactivationRaces };
