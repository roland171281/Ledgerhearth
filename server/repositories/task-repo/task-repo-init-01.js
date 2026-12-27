'use strict';

/**
 * Factory module createTaskRepo: initialization statements (task-repo-init-01).
 */

function runTaskRepoInit01(__ctx) {
  __ctx.assertAssignable = (q, userId, projectId) =>
    __ctx.projects.assertAssignable(q, userId, projectId);
  __ctx.assignableProjectId = (q, userId, projectId) =>
    __ctx.projects.assignableProjectId(q, userId, projectId);
}

module.exports = { runTaskRepoInit01 };
