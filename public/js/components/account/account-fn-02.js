'use strict';

/**
 * Factory module createAccountUI: functions (account-fn-02).
 */

import { runSettingsInit01 } from './settings/settings-init-01.js';
import { runSettingsInit02 } from './settings/settings-init-02.js';
import { runSettingsInit03 } from './settings/settings-init-03.js';

/** Installs account settings modal functions. */
export function installAccountFn02(__ctx) {
  
  
  function openSettingsModal(initialTab = 'account') {
  const __lc = { initialTab };

  runSettingsInit01(__ctx, __lc);
  runSettingsInit02(__ctx, __lc);
  runSettingsInit03(__ctx, __lc);

}

  return { openSettingsModal };
}
