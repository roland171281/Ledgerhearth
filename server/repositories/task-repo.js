'use strict';

const { installTaskRepoFn01 } = require('./task-repo/task-repo-fn-01.js');
const { installTaskRepoFn02 } = require('./task-repo/task-repo-fn-02.js');
const { installTaskRepoFn03 } = require('./task-repo/task-repo-fn-03.js');
const { runTaskRepoInit01 } = require('./task-repo/task-repo-init-01.js');

const { ERROR_CODES, HttpError } = require('../errors');
const {
  LISTS,
  DATE_RE,
  uid,
  normTags,
  clampHours,
  clampPriority,
} = require('../domain');
const { parseJsonCol } = require('../services/history-service');

/** Tasks, full-state assembly and revision restore. */
function createTaskRepo(db, { history, tags, projects, access, pages = null, links = null }) {
  const __ctx = {
    db,
    history,
    tags,
    projects,
    access,
    pages,
    links,
    uid,
    LISTS,
    clampPriority,
    normTags,
    DATE_RE,
    clampHours,
    HttpError,
    ERROR_CODES,
    parseJsonCol,
  };
  for (const install of [installTaskRepoFn01, installTaskRepoFn02, installTaskRepoFn03]) Object.assign(__ctx, install(__ctx));
  runTaskRepoInit01(__ctx);


  return {
    getState: __ctx.getState,
    createTask: __ctx.createTask,
    getTaskById: __ctx.getTaskById,
    updateTask: __ctx.updateTask,
    deleteTask: __ctx.deleteTask,
    restoreTaskRevision: __ctx.restoreTaskRevision,
    purgeTask: __ctx.purgeTask,
    lockTaskAccessTx: __ctx.lockTaskAccessTx,
  };
}

module.exports = { createTaskRepo };
