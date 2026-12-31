'use strict';

/** Installs settings tab navigation and lazy pane rendering. */
export function installSettingsTabNavigation(__ctx, __lc) {
      __lc.showTab = (name) => {
        if (name === 'admin' && !__lc.isAdmin) name = 'account';
        for (const tab of __lc.tabs) {
          const active = tab.dataset.settingsTab === name;
          tab.classList.toggle('active', active);
          tab.setAttribute('aria-selected', String(active));
        }
        for (const pane of __lc.panes) pane.hidden = pane.dataset.settingsPane !== name;
        if (name === 'admin' && !__lc.adminRendered) {
          __lc.adminRendered = true;
          __ctx.adminUsers.renderInto(__lc.bd.querySelector('#admin-pane'));
        }
        if (name === 'system' && !__lc.systemRendered) {
          __lc.systemRendered = true;
          __lc.renderSystem();
        }
      };


      for (const tab of __lc.tabs) tab.onclick = () => __lc.showTab(tab.dataset.settingsTab);


      __lc.showTab(__lc.initialTab);



}
