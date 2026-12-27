'use strict';

/** Constructor guards reject truthy values that cannot enforce shared policy. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCommentRepo } = require('../server/repositories/comment-repo');
const { createSubtaskRepo } = require('../server/repositories/subtask-repo');
const { createDiaryRepo } = require('../server/repositories/diary-repo');
const { createProjectRepo } = require('../server/repositories/project-repo');

test('comment, subtask, and diary repositories reject incomplete policy functions', () => {
  const authorize = async () => true;
  const lockTask = async () => {};
  const lockProject = async () => {};
  const invalid = [
    () => createCommentRepo({}, { policy: { authorize: true }, lockTaskAccessTx: lockTask }),
    () => createCommentRepo({}, { policy: { authorize }, lockTaskAccessTx: true }),
    () => createSubtaskRepo({}, { history: {}, policy: { authorize: true }, lockTaskAccessTx: lockTask }),
    () => createSubtaskRepo({}, { history: {}, policy: { authorize }, lockTaskAccessTx: true }),
    () => createDiaryRepo({}, { history: {}, policy: { authorize: true, lockProjectTx: lockProject }, lockTaskAccessTx: lockTask }),
    () => createDiaryRepo({}, { history: {}, policy: { authorize, lockProjectTx: true }, lockTaskAccessTx: lockTask }),
    () => createDiaryRepo({}, { history: {}, policy: { authorize, lockProjectTx: lockProject }, lockTaskAccessTx: true }),
  ];
  for (const create of invalid) assert.throws(create, TypeError);

  assert.doesNotThrow(() => createCommentRepo({}, { policy: { authorize }, lockTaskAccessTx: lockTask }));
  assert.doesNotThrow(() => createSubtaskRepo({}, { history: {}, policy: { authorize }, lockTaskAccessTx: lockTask }));
  assert.doesNotThrow(() => createDiaryRepo({}, {
    history: {}, policy: { authorize, lockProjectTx: lockProject }, lockTaskAccessTx: lockTask,
  }));
});

test('project repository requires its complete shared authorization policy', () => {
  const methods = ['authorize', 'projectCapabilities', 'roleFor', 'membersFor', 'lockProjectTx'];
  for (const missing of methods) {
    const access = Object.fromEntries(methods.filter((name) => name !== missing).map((name) => [name, () => {}]));
    assert.throws(() => createProjectRepo({}, { access }), TypeError);
  }
});
