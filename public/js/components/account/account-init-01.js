'use strict';

/**
 * Factory module createAccountUI: initialization statements (account-init-01).
 */

export function runAccountInit01(__ctx) {
  
  __ctx.adminUsers = __ctx.createAdminUsersUI({ getUser: __ctx.getUser });
  
}
