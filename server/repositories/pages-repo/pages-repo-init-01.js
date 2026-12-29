'use strict';

/**
 * Factory module createPagesRepo: initialization statements (pages-repo-init-01).
 */

function runPagesRepoInit01(__ctx) {
  
    __ctx.t = __ctx.assertIdent(__ctx.table);
  
  
    __ctx.oc = __ctx.assertIdent(__ctx.ownerColumn);

    if (typeof __ctx.access?.authorize !== 'function' ||
        typeof __ctx.access?.lockProjectTx !== 'function' ||
        typeof __ctx.access?.projectMembershipPredicate !== 'function') {
      throw new TypeError('Pages repository requires the complete shared project authorization policy.');
    }
  
}

module.exports = { runPagesRepoInit01 };
