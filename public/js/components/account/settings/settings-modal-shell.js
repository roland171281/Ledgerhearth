'use strict';

/**
 * Account settings modal shell and initial DOM references.
 */

/** Creates the settings modal shell and its initial tab and close references. */
export function initializeSettingsModalShell(__ctx, __lc) {
  
      document.querySelector('.account-backdrop')?.remove();
  
  
      __lc.me = __ctx.getUser() || {};
      __lc.returnFocus = document.activeElement;
  
  
      __lc.isAdmin = __lc.me.role === 'admin';
  
  
      __lc.bd = document.createElement('div');
  
  
      __lc.bd.className = 'confirm-backdrop account-backdrop';
  
  
      __lc.bd.innerHTML = `
        <div class="account-box settings-box">
          <div class="account-head">
            <h3 data-testid="account-title">${__ctx.tr('Konto & Einstellungen')} <span class="settings-user">(${__lc.me.username || ''})</span></h3>
            <button class="acc-close" title="${__ctx.tr('Schließen')}">✕</button>
          </div>
          <div class="settings-layout">
            <nav class="settings-nav" role="tablist">
              <button type="button" data-settings-tab="account" role="tab">${__ctx.tr('Konto')}</button>
              <button type="button" data-settings-tab="appearance" role="tab">${__ctx.tr('Darstellung')}</button>
              <button type="button" data-settings-tab="security" role="tab">${__ctx.tr('Sicherheit')}</button>
              ${__lc.isAdmin ? `<button type="button" data-settings-tab="admin" role="tab">${__ctx.tr('Administration')}</button>` : ''}
              ${__lc.isAdmin ? `<button type="button" data-settings-tab="system" role="tab">${__ctx.tr('System')}</button>` : ''}
            </nav>
            <div class="settings-content">
              <section data-settings-pane="account" role="tabpanel">
                <div class="acc-section">
                  <h4>${__ctx.tr('Konto')}</h4>
                  <div class="settings-account-info">
                    <div><span>${__ctx.tr('Benutzername')}</span><strong>@${__lc.me.username || ''}</strong></div>
                    <div><span>${__ctx.tr('Rolle')}</span><strong>${__lc.me.role === 'admin' ? __ctx.tr('Admin') : __ctx.tr('Member')}</strong></div>
                    <div><span>${__ctx.tr('Quelle')}</span><strong>${__lc.me.auth_source || 'local'}</strong></div>
                    <div><span>${__ctx.tr('Letzter Login')}</span><strong>${__lc.me.last_login_at ? __ctx.fmtTime(__lc.me.last_login_at) : __ctx.tr('noch nie angemeldet')}</strong></div>
                  </div>
                </div>
                <div class="acc-section">
                  <h4>${__ctx.tr('Sprache')}</h4>
                  <select id="acc-locale" data-testid="locale-select" class="acc-locale">
                    ${__ctx.i18n.availableLocales().map((l) => `<option value="${l.id}"${l.id === __ctx.i18n.getLocale() ? ' selected' : ''}>${l.label}</option>`).join('')}
                  </select>
                </div>
              </section>
              <section data-settings-pane="appearance" role="tabpanel" hidden>
                <div class="acc-section">
                  <h4>${__ctx.tr('Farbschema')}</h4>
                  <div class="theme-grid" id="theme-grid">
                    ${__ctx.THEMES.map((theme) => `<button type="button" class="theme-card${theme.id === (document.body.dataset.theme || 'light') ? ' active' : ''}" data-theme-id="${theme.id}" aria-pressed="${theme.id === (document.body.dataset.theme || 'light')}">
                      <span class="theme-preview" style="--tp-bg:${theme.preview.bg};--tp-card:${theme.preview.card};--tp-accent:${theme.preview.accent};--tp-text:${theme.preview.text};--tp-calendar:${theme.preview.calendar};--tp-icon:${theme.preview.icon}">
                        <span class="tp-card"></span><span class="tp-line"></span><span class="tp-accent"></span>
                        <span class="tp-calendar"></span><span class="tp-icon"></span>
                      </span>
                      <span class="theme-label">${__ctx.tr(theme.label)}</span>
                    </button>`).join('')}
                  </div>
                </div>
                <div class="acc-section">
                  <h4>${__ctx.tr('Akzentfarbe')}</h4>
                  <div class="settings-accent">
                    <input type="color" id="acc-accent" value="${localStorage.getItem('accent') || __ctx.effectiveAccent()}" />
                    <button type="button" class="acc-btn" id="acc-accent-reset">${__ctx.tr('Standard')}</button>
                  </div>
                  <div class="admin-hint">${__ctx.tr('Die Akzentfarbe wird auf das gewählte Farbschema abgestimmt.')}</div>
                </div>
                <div class="acc-section">
                  <h4>${__ctx.tr('Schriftgröße')}</h4>
                  <div class="font-size-options" id="font-size-options">
                    ${__ctx.FONT_SIZES.map((size) => `<button type="button" data-font-size="${size.id}" aria-pressed="${size.id === (document.documentElement.dataset.fontSize || 'normal')}">${__ctx.tr(size.label)}</button>`).join('')}
                  </div>
                  <div class="font-size-preview">${__ctx.tr('Aufgabe erfassen, planen und abschließen.')}</div>
                </div>
              </section>
              <section data-settings-pane="security" role="tabpanel" hidden>
                <div class="acc-section">
                  <h4>${__ctx.tr('MCP / API-Tokens')}</h4>
                  <div class="acc-token-create">
                    <input id="tok-label" placeholder="${__ctx.tr('Label (z. B. Arbeits-Laptop)')}" autocomplete="off" />
                    <button id="tok-add">${__ctx.tr('Token erzeugen')}</button>
                  </div>
                  <div id="tok-created" class="tok-created" style="display:none"></div>
                  <div id="tok-list" class="tok-list">${__ctx.tr('Lade…')}</div>
                </div>
                <div class="acc-section">
                  <h4>${__ctx.tr('Passwort ändern')}</h4>
                  <div class="acc-pw-row">
                    <input type="text" name="username" autocomplete="username" value="${__lc.me.username || ''}" hidden tabindex="-1" aria-hidden="true" />
                    <input id="pw-old" type="password" placeholder="${__ctx.tr('Aktuelles Passwort')}" autocomplete="current-password" />
                    <input id="pw-new" type="password" placeholder="${__ctx.tr('Neues Passwort (min. 4 Zeichen)')}" autocomplete="new-password" />
                    <button id="pw-save">${__ctx.tr('Speichern')}</button>
                  </div>
                  <div id="pw-msg" class="acc-msg"></div>
                </div>
                <div class="acc-section">
                  <h4>${__ctx.tr('Sessions')}</h4>
                  <button type="button" class="acc-btn" id="acc-logout-all">${__ctx.tr('Alle Sessions abmelden')}</button>
                </div>
              </section>
              ${__lc.isAdmin ? `<section data-settings-pane="admin" role="tabpanel" hidden><div id="admin-pane"></div></section>` : ''}
              ${__lc.isAdmin ? `<section data-settings-pane="system" role="tabpanel" hidden><div id="system-pane"></div></section>` : ''}
            </div>
          </div>
          <div class="acc-actions settings-footer">
            <div class="settings-footer-left">
              ${__ctx.api.hasElectronBridge?.() ? `<button id="acc-server">${__ctx.tr('Server-URL ändern')}</button>` : ''}
              <button id="acc-logout" class="danger">${__ctx.tr('Abmelden')}</button>
            </div>
            <button type="button" id="acc-close-footer" class="acc-btn">${__ctx.tr('Schließen')}</button>
          </div>
        </div>
      `;
  
  
      document.body.appendChild(__lc.bd);
  
  
      __lc.close = () => {
        __lc.bd.remove();
        if (__lc.returnFocus?.isConnected) __lc.returnFocus.focus({ preventScroll: true });
      };
  
  
      __lc.bd.querySelector('.acc-close').onclick = __lc.close;
  
  
      __lc.bd.querySelector('#acc-close-footer').onclick = __lc.close;
  
  
      __lc.bd.addEventListener('mousedown', (e) => { if (e.target === __lc.bd) __lc.close(); });
  
  
    
      __lc.tabs = [...__lc.bd.querySelectorAll('[data-settings-tab]')];
  
  
      __lc.panes = [...__lc.bd.querySelectorAll('[data-settings-pane]')];
  
  
      __lc.adminRendered = false;
  
  
      __lc.systemRendered = false;
  
}
