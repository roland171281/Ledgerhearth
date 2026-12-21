'use strict';

/**
 * Factory module createTaskRepo: initialization statements (task-repo-init-01).
 */

function runTaskRepoInit01(__ctx) {
  
    // Project assignment guard (active + owned). Optional so direct repo
    // constructions in older call sites keep working.
    __ctx.assertAssignable = __ctx.projects && __ctx.projects.assertAssignable
      ? (q, u, p) => __ctx.projects.assertAssignable(q, u, p)
      : async (q, u, p) => (p ? String(p) : null);
  
  
    __ctx.assignableProjectId = __ctx.projects && __ctx.projects.assignableProjectId
      ? (q, u, p) => __ctx.projects.assignableProjectId(q, u, p)
      : async (q, u, p) => (p ? String(p) : null);
  
}

module.exports = { runTaskRepoInit01 };
