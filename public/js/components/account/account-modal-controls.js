'use strict';

/** Installs the account and settings modal openers. */
import { initializeSettingsModalShell } from './settings/settings-modal-shell.js';
import { installSystemSettingsPane } from './settings/system-settings-pane.js';
import { installSettingsTabNavigation } from './settings/settings-tab-navigation.js';
import { installSettingsAppearanceControls } from './settings/settings-appearance-controls.js';
import { installSettingsAccountActions } from './settings/settings-account-actions.js';

/** Installs the account and settings modal openers. */
export function installAccountModalControls(__ctx) {
  function openSettingsModal(initialTab = 'account') {
  const __lc = { initialTab };

  initializeSettingsModalShell(__ctx, __lc);
  installSystemSettingsPane(__ctx, __lc);
  installSettingsTabNavigation(__ctx, __lc);
  installSettingsAppearanceControls(__ctx, __lc);
  installSettingsAccountActions(__ctx, __lc);

}

  function openAccountModal() {
    __ctx.openSettingsModal('account');
  }

  return { openSettingsModal, openAccountModal };
}
