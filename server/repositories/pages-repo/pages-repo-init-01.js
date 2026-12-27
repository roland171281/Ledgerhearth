'use strict';

/**
 * Factory module createPagesRepo: initialization statements (pages-repo-init-01).
 */

function runPagesRepoInit01(__ctx) {
  
    __ctx.t = __ctx.assertIdent(__ctx.table);
  
  
    __ctx.oc = __ctx.assertIdent(__ctx.ownerColumn);

    if (typeof __ctx.access?.projectMembershipPredicate !== 'function') {
      throw new TypeError('Pages repository requires the shared project membership policy.');
    }
  
  
    if (typeof __ctx.resolveAccess !== 'function') throw new Error('createPagesRepo requires resolveAccess');
    if (typeof __ctx.lockWrite !== 'function') throw new Error('createPagesRepo requires lockWrite');
  
}

module.exports = { runPagesRepoInit01 };
