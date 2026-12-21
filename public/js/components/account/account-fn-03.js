'use strict';

/**
 * Factory module createAccountUI: functions (account-fn-03).
 */

export function installAccountFn03(__ctx) {
  
  
  function openAccountModal() {
    __ctx.openSettingsModal('account');
  }

  return { openAccountModal };
}
