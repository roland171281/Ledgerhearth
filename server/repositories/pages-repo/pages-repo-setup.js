'use strict';

/**
 * Validate and normalize the page repository's trusted configuration.
 */

function configurePagesRepoContext(__ctx) {
  
    __ctx.t = __ctx.assertIdent(__ctx.table);
  
  
    __ctx.oc = __ctx.assertIdent(__ctx.ownerColumn);

    if (typeof __ctx.access?.authorize !== 'function' ||
        typeof __ctx.access?.lockProjectTx !== 'function' ||
        typeof __ctx.access?.projectMembershipPredicate !== 'function') {
      throw new TypeError('Pages repository requires the complete shared project authorization policy.');
    }
  
}

module.exports = { configurePagesRepoContext };
