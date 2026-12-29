'use strict';

/** Installs the account and settings modal openers. */
import { runSettingsInit01 } from './settings/settings-init-01.js';
import { installSystemSettingsPane } from './settings/system-settings-pane.js';
import { runSettingsInit03 } from './settings/settings-init-03.js';

/** Installs the account and settings modal openers. */
export function installAccountModalControls(__ctx) {
  function openSettingsModal(initialTab = 'account') {
  const __lc = { initialTab };

  runSettingsInit01(__ctx, __lc);
  installSystemSettingsPane(__ctx, __lc);
  runSettingsInit03(__ctx, __lc);

}

  function openAccountModal() {
    __ctx.openSettingsModal('account');
  }

  return { openSettingsModal, openAccountModal };
}
