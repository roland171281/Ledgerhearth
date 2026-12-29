'use strict';

/** Installs the account and settings modal openers. */
import { initializeSettingsModalShell } from './settings/settings-modal-shell.js';
import { installSystemSettingsPane } from './settings/system-settings-pane.js';
import { runSettingsInit03 } from './settings/settings-init-03.js';

/** Installs the account and settings modal openers. */
export function installAccountModalControls(__ctx) {
  function openSettingsModal(initialTab = 'account') {
  const __lc = { initialTab };

  initializeSettingsModalShell(__ctx, __lc);
  installSystemSettingsPane(__ctx, __lc);
  runSettingsInit03(__ctx, __lc);

}

  function openAccountModal() {
    __ctx.openSettingsModal('account');
  }

  return { openSettingsModal, openAccountModal };
}
