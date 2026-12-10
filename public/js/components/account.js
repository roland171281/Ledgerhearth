'use strict';

import { api } from '../core/api.js';

import { $, tr, i18n, fmtTime } from '../core/format.js';
import { iconSvg } from '../core/icons.js';
import { createAdminUsersUI } from './admin-users.js';
import { THEMES } from '../core/themes.js';
import { FONT_SIZES } from '../core/font-size.js';

export function createAccountUI({
  getUser, setUser, render, applyUserPreferences, applyTheme, setFontSize, effectiveAccent, setAccent,
  loadAllData, flushMutations, setOverlay, resetData,
}) {
const adminUsers = createAdminUsersUI({ getUser });
/* ---------- Auth & Account ---------- */
function renderAccountBar() {
  const bar = $('#account-bar');
  if (!bar) return;
  if (!getUser()) {
    bar.innerHTML = '';
    return;
  }
  bar.innerHTML = '';
  const name = document.createElement('span');
  name.className = 'acc-user';
  name.innerHTML = `${iconSvg('user-round', 'icon-account')}<span class="acc-user-label"></span>`;
  name.querySelector('.acc-user-label').textContent = getUser().display_name || getUser().username;
  name.title = '@' + getUser().username;
  const btn = document.createElement('button');
  btn.className = 'acc-btn';
  btn.textContent = tr('Konto');
  btn.dataset.testid = 'account-btn';
  btn.onclick = openAccountModal;

  bar.append(name, btn);
}

function showAuthGate(needsSetup) {
  return new Promise((resolve) => {
    document.querySelector('.auth-backdrop')?.remove();
    const bd = document.createElement('div');
    bd.className = 'auth-backdrop';
    bd.innerHTML = `
      <form class="auth-card">
        <h2>${needsSetup ? tr('Ersteinrichtung') : tr('Anmeldung')}</h2>
        <div class="auth-sub">${needsSetup
          ? tr('Ersten Benutzer für diese myTODOs-Instanz anlegen.')
          : tr('Bitte mit deinem Konto anmelden.')}</div>
        <label>${tr('Benutzername')}
          <input id="auth-user" autocomplete="username" required />
        </label>
        ${needsSetup ? `<label>${tr('Anzeigename (optional)')}<input id="auth-display" /></label>` : ''}
        <label>${tr('Passwort')}
          <input id="auth-pass" type="password" autocomplete="${needsSetup ? 'new-password' : 'current-password'}" required />
        </label>
        <div class="auth-err" id="auth-err"></div>
        <button type="submit" class="auth-submit">${needsSetup ? tr('Benutzer anlegen & starten') : tr('Anmelden')}</button>
      </form>
    `;
    document.body.appendChild(bd);
    const form = bd.querySelector('form');
    const errEl = bd.querySelector('#auth-err');
    const userInp = bd.querySelector('#auth-user');
    userInp.focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      errEl.textContent = '';
      const username = userInp.value.trim();
      const password = bd.querySelector('#auth-pass').value;
      const displayName = bd.querySelector('#auth-display')?.value.trim() || username;
      try {
        const res = needsSetup
          ? await api.setupFirstUser(username, password, displayName)
          : await api.login(username, password);
        setUser(res.user);
        applyUserPreferences(getUser());
        bd.remove();
        if (res.user && res.user.must_change_password) {
          resolve(await showPasswordChangeGate(res.user, { oldPassword: password }));
          return;
        }
        resolve(getUser());
      } catch (err) {
        errEl.textContent = i18n.errorMessage(err) || tr('Anmeldung fehlgeschlagen');
      }
    };
  });
}

function showPasswordChangeGate(user, { oldPassword = '' } = {}) {
  return new Promise((resolve) => {
    document.querySelector('.auth-backdrop')?.remove();
    const bd = document.createElement('div');
    bd.className = 'auth-backdrop';
    bd.innerHTML = `
      <form class="auth-card">
        <h2>${tr('Passwort ändern')}</h2>
        <div class="auth-sub">${tr('Dein temporäres Passwort muss vor der weiteren Nutzung geändert werden.')}</div>
        <label>${tr('Aktuelles Passwort')}
          <input id="pc-old" type="password" autocomplete="current-password" required />
        </label>
        <label>${tr('Neues Passwort')}
          <input id="pc-new" type="password" autocomplete="new-password" required />
        </label>
        <label>${tr('Neues Passwort wiederholen')}
          <input id="pc-repeat" type="password" autocomplete="new-password" required />
        </label>
        <div class="auth-err" id="pc-err"></div>
        <button type="submit" class="auth-submit">${tr('Passwort speichern')}</button>
        <button type="button" class="auth-secondary" id="pc-logout">${tr('Abmelden')}</button>
      </form>
    `;
    document.body.appendChild(bd);
    const form = bd.querySelector('form');
    const errEl = bd.querySelector('#pc-err');
    const oldEl = bd.querySelector('#pc-old');
    oldEl.value = oldPassword;
    (oldPassword ? bd.querySelector('#pc-new') : oldEl).focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      errEl.textContent = '';
      const oldValue = oldEl.value;
      const next = bd.querySelector('#pc-new').value;
      const repeat = bd.querySelector('#pc-repeat').value;
      if (next !== repeat) {
        errEl.textContent = tr('Die Passwörter stimmen nicht überein');
        return;
      }
      try {
        const res = await api.changePassword(oldValue, next);
        setUser(res.user);
        applyUserPreferences(res.user);
        bd.remove();
        resolve(res.user);
      } catch (err) {
        errEl.textContent = i18n.errorMessage(err) || tr('Passwort konnte nicht geändert werden');
      }
    };
    bd.querySelector('#pc-logout').onclick = async () => {
      await api.logout();
      setUser(null);
      bd.remove();
      resolve(await showAuthGate(false));
    };
  });
}

function openSettingsModal(initialTab = 'account') {
  document.querySelector('.account-backdrop')?.remove();
  const me = getUser() || {};
  const isAdmin = me.role === 'admin';
  const bd = document.createElement('div');
  bd.className = 'confirm-backdrop account-backdrop';
  bd.innerHTML = `
    <div class="account-box settings-box">
      <div class="account-head">
        <h3 data-testid="account-title">${tr('Konto & Einstellungen')} <span class="settings-user">(${me.username || ''})</span></h3>
        <button class="acc-close" title="${tr('Schließen')}">✕</button>
      </div>
      <div class="settings-layout">
        <nav class="settings-nav" role="tablist">
          <button type="button" data-settings-tab="account" role="tab">${tr('Konto')}</button>
          <button type="button" data-settings-tab="appearance" role="tab">${tr('Darstellung')}</button>
          <button type="button" data-settings-tab="security" role="tab">${tr('Sicherheit')}</button>
          ${isAdmin ? `<button type="button" data-settings-tab="admin" role="tab">${tr('Administration')}</button>` : ''}
          ${isAdmin ? `<button type="button" data-settings-tab="system" role="tab">${tr('System')}</button>` : ''}
        </nav>
        <div class="settings-content">
          <section data-settings-pane="account" role="tabpanel">
            <div class="acc-section">
              <h4>${tr('Konto')}</h4>
              <div class="settings-account-info">
                <div><span>${tr('Benutzername')}</span><strong>@${me.username || ''}</strong></div>
                <div><span>${tr('Rolle')}</span><strong>${me.role === 'admin' ? tr('Admin') : tr('Member')}</strong></div>
                <div><span>${tr('Quelle')}</span><strong>${me.auth_source || 'local'}</strong></div>
                <div><span>${tr('Letzter Login')}</span><strong>${me.last_login_at ? fmtTime(me.last_login_at) : tr('noch nie angemeldet')}</strong></div>
              </div>
            </div>
            <div class="acc-section">
              <h4>${tr('Sprache')}</h4>
              <select id="acc-locale" data-testid="locale-select" class="acc-locale">
                ${i18n.availableLocales().map((l) => `<option value="${l.id}"${l.id === i18n.getLocale() ? ' selected' : ''}>${l.label}</option>`).join('')}
              </select>
            </div>
          </section>
          <section data-settings-pane="appearance" role="tabpanel" hidden>
            <div class="acc-section">
              <h4>${tr('Farbschema')}</h4>
              <div class="theme-grid" id="theme-grid">
                ${THEMES.map((theme) => `<button type="button" class="theme-card${theme.id === (document.body.dataset.theme || 'light') ? ' active' : ''}" data-theme-id="${theme.id}" aria-pressed="${theme.id === (document.body.dataset.theme || 'light')}">
                  <span class="theme-preview" style="--tp-bg:${theme.preview.bg};--tp-card:${theme.preview.card};--tp-accent:${theme.preview.accent};--tp-text:${theme.preview.text};--tp-calendar:${theme.preview.calendar};--tp-icon:${theme.preview.icon}">
                    <span class="tp-card"></span><span class="tp-line"></span><span class="tp-accent"></span>
                    <span class="tp-calendar"></span><span class="tp-icon"></span>
                  </span>
                  <span class="theme-label">${tr(theme.label)}</span>
                </button>`).join('')}
              </div>
            </div>
            <div class="acc-section">
              <h4>${tr('Akzentfarbe')}</h4>
              <div class="settings-accent">
                <input type="color" id="acc-accent" value="${localStorage.getItem('accent') || effectiveAccent()}" />
                <button type="button" class="acc-btn" id="acc-accent-reset">${tr('Standard')}</button>
              </div>
              <div class="admin-hint">${tr('Die Akzentfarbe wird auf das gewählte Farbschema abgestimmt.')}</div>
            </div>
            <div class="acc-section">
              <h4>${tr('Schriftgröße')}</h4>
              <div class="font-size-options" id="font-size-options">
                ${FONT_SIZES.map((size) => `<button type="button" data-font-size="${size.id}" aria-pressed="${size.id === (document.documentElement.dataset.fontSize || 'normal')}">${tr(size.label)}</button>`).join('')}
              </div>
              <div class="font-size-preview">${tr('Aufgabe erfassen, planen und abschließen.')}</div>
            </div>
          </section>
          <section data-settings-pane="security" role="tabpanel" hidden>
            <div class="acc-section">
              <h4>${tr('MCP / API-Tokens')}</h4>
              <div class="acc-token-create">
                <input id="tok-label" placeholder="${tr('Label (z. B. Arbeits-Laptop)')}" autocomplete="off" />
                <button id="tok-add">${tr('Token erzeugen')}</button>
              </div>
              <div id="tok-created" class="tok-created" style="display:none"></div>
              <div id="tok-list" class="tok-list">${tr('Lade…')}</div>
            </div>
            <div class="acc-section">
              <h4>${tr('Passwort ändern')}</h4>
              <div class="acc-pw-row">
                <input type="text" name="username" autocomplete="username" value="${me.username || ''}" hidden tabindex="-1" aria-hidden="true" />
                <input id="pw-old" type="password" placeholder="${tr('Aktuelles Passwort')}" autocomplete="current-password" />
                <input id="pw-new" type="password" placeholder="${tr('Neues Passwort (min. 4 Zeichen)')}" autocomplete="new-password" />
                <button id="pw-save">${tr('Speichern')}</button>
              </div>
              <div id="pw-msg" class="acc-msg"></div>
            </div>
            <div class="acc-section">
              <h4>${tr('Sessions')}</h4>
              <button type="button" class="acc-btn" id="acc-logout-all">${tr('Alle Sessions abmelden')}</button>
            </div>
          </section>
          ${isAdmin ? `<section data-settings-pane="admin" role="tabpanel" hidden><div id="admin-pane"></div></section>` : ''}
          ${isAdmin ? `<section data-settings-pane="system" role="tabpanel" hidden><div id="system-pane"></div></section>` : ''}
        </div>
      </div>
      <div class="acc-actions settings-footer">
        ${api.hasElectronBridge?.() ? `<button id="acc-server">${tr('Server-URL ändern')}</button>` : ''}
        <button id="acc-logout" class="danger">${tr('Abmelden')}</button>
      </div>
    </div>
  `;
  document.body.appendChild(bd);
  const close = () => bd.remove();
  bd.querySelector('.acc-close').onclick = close;
  bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });

  const tabs = [...bd.querySelectorAll('[data-settings-tab]')];
  const panes = [...bd.querySelectorAll('[data-settings-pane]')];
  let adminRendered = false;
  let systemRendered = false;

  const renderSystem = async () => {
    const pane = bd.querySelector('#system-pane');
    pane.innerHTML = `
      <div class="acc-section">
        <h4>${tr('Systeminformationen')}</h4>
        <div class="settings-account-info" id="system-info">${tr('Lade…')}</div>
        <div class="admin-hint">${tr('Die Upgrade-Funktion wird in einem späteren Schritt ergänzt.')}</div>
        <button type="button" class="acc-btn" id="system-refresh">${tr('Aktualisieren')}</button>
      </div>
    `;
    const info = pane.querySelector('#system-info');
    const addRow = (label, value, testid) => {
      const row = document.createElement('div');
      const key = document.createElement('span');
      key.textContent = label;
      const val = document.createElement('strong');
      val.textContent = value;
      if (testid) val.dataset.testid = testid;
      row.append(key, val);
      info.appendChild(row);
    };
    const load = async () => {
      info.textContent = tr('Lade…');
      try {
        const v = await api.getVersion();
        const build = v.buildTime ? new Date(v.buildTime) : null;
        const buildText = build && !Number.isNaN(build.getTime())
          ? build.toLocaleString(i18n.getLocale())
          : (v.buildTime || '—');
        info.innerHTML = '';
        addRow(tr('App-Version'), `v${v.appVersion}`, 'system-app-version');
        addRow(tr('Schema-Version'), v.schemaVersion ? `${v.schemaVersion} / ${v.latestSchemaVersion}` : tr('Unbekannt'), 'system-schema-version');
        addRow(tr('Commit'), v.commit || '—', 'system-commit');
        addRow(tr('Build'), buildText, 'system-build');
        addRow(tr('Datenbank'), v.database === 'pg' ? 'PostgreSQL' : 'PGlite', 'system-database');
        addRow(tr('Kompatibel'), v.compatible === null ? tr('Unbekannt') : (v.compatible ? tr('Ja') : tr('Nein')), 'system-compatible');
      } catch (err) {
        info.textContent = i18n.errorMessage(err) || tr('Systeminformationen konnten nicht geladen werden');
      }
    };
    pane.querySelector('#system-refresh').onclick = load;
    await load();
  };

  const showTab = (name) => {
    if (name === 'admin' && !isAdmin) name = 'account';
    for (const tab of tabs) {
      const active = tab.dataset.settingsTab === name;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    }
    for (const pane of panes) pane.hidden = pane.dataset.settingsPane !== name;
    if (name === 'admin' && !adminRendered) {
      adminRendered = true;
      adminUsers.renderInto(bd.querySelector('#admin-pane'));
    }
    if (name === 'system' && !systemRendered) {
      systemRendered = true;
      renderSystem();
    }
  };
  for (const tab of tabs) tab.onclick = () => showTab(tab.dataset.settingsTab);
  showTab(initialTab);

  const themeCards = [...bd.querySelectorAll('.theme-card')];
  const markTheme = (id) => {
    for (const card of themeCards) {
      const active = card.dataset.themeId === id;
      card.classList.toggle('active', active);
      card.setAttribute('aria-pressed', String(active));
    }
  };
  for (const card of themeCards) {
    card.onclick = () => {
      applyTheme(card.dataset.themeId);
      markTheme(card.dataset.themeId);
      const accent = bd.querySelector('#acc-accent');
      if (accent && !localStorage.getItem('accent')) {
        requestAnimationFrame(() => { accent.value = effectiveAccent(); });
      }
    };
  }
  const accentInput = bd.querySelector('#acc-accent');
  accentInput.addEventListener('input', () => setAccent(accentInput.value));
  accentInput.addEventListener('change', () => setAccent(accentInput.value));
  bd.querySelector('#acc-accent-reset').onclick = () => {
    setAccent('');
    requestAnimationFrame(() => { accentInput.value = effectiveAccent(); });
  };
  const fontButtons = [...bd.querySelectorAll('[data-font-size]')];
  const markFontSize = (id) => {
    for (const button of fontButtons) button.setAttribute('aria-pressed', String(button.dataset.fontSize === id));
  };
  for (const button of fontButtons) {
    button.onclick = () => {
      setFontSize(button.dataset.fontSize);
      markFontSize(button.dataset.fontSize);
    };
  }

  const loadTokens = async () => {
    const listEl = bd.querySelector('#tok-list');
    try {
      const { tokens } = await api.listTokens();
      if (!tokens.length) { listEl.innerHTML = `<div class="c-empty">${tr('Noch keine Tokens vorhanden')}</div>`; return; }
      listEl.innerHTML = '';
      for (const tok of tokens) {
        const row = document.createElement('div');
        row.className = 'tok-row';
        const info = document.createElement('span');
        info.className = 'tok-info';
        info.textContent = `${tok.label || 'Token'} · ${fmtTime(tok.createdAt)}${tok.lastUsedAt ? ` · ${tr('zuletzt')} ` + fmtTime(tok.lastUsedAt) : ''}`;
        const del = document.createElement('button');
        del.className = 'mini-x';
        del.textContent = '✕';
        del.title = tr('Token widerrufen');
        del.onclick = async () => { await api.deleteToken(tok.id); loadTokens(); };
        row.append(info, del);
        listEl.appendChild(row);
      }
    } catch (err) {
      listEl.textContent = i18n.errorMessage(err);
    }
  };
  loadTokens();

  bd.querySelector('#tok-add').onclick = async () => {
    const label = bd.querySelector('#tok-label').value.trim() || 'MCP';
    const created = await api.createToken(label);
    bd.querySelector('#tok-label').value = '';
    const box = bd.querySelector('#tok-created');
    box.style.display = '';
    box.innerHTML = '';
    const txt = document.createElement('code');
    txt.textContent = created.token;
    const cp = document.createElement('button');
    cp.textContent = tr('Kopieren');
    cp.onclick = () => { navigator.clipboard?.writeText(created.token); cp.textContent = tr('Kopiert ✓'); };
    const hint = document.createElement('div');
    hint.className = 'tok-hint';
    hint.textContent = tr('Nur jetzt sichtbar — als MYTODOS_API_TOKEN für mcp-server.js verwenden.');
    box.append(txt, cp, hint);
    loadTokens();
  };

  bd.querySelector('#pw-save').onclick = async () => {
    const msg = bd.querySelector('#pw-msg');
    msg.textContent = '';
    try {
      const res = await api.changePassword(bd.querySelector('#pw-old').value, bd.querySelector('#pw-new').value);
      if (res && res.user) setUser(res.user);
      bd.querySelector('#pw-old').value = '';
      bd.querySelector('#pw-new').value = '';
      msg.textContent = tr('Passwort geändert ✓');
    } catch (err) {
      msg.textContent = i18n.errorMessage(err);
    }
  };

  bd.querySelector('#acc-locale').onchange = async (e) => {
    const locale = e.target.value;
    i18n.setLocale(locale);
    try {
      const res = await api.updatePreferences({ locale });
      if (res && res.user) setUser(res.user);
    } catch (err) {
      console.error('[prefs]', err);
    }
    close();
    renderAccountBar();
    render();
  };

  bd.querySelector('#acc-server')?.addEventListener('click', () => {
    close();
    api.configureServer?.();
  });

  bd.querySelector('#acc-logout-all').onclick = async () => {
    flushMutations();
    await api.logoutAll();
    setUser(null);
    resetData();
    setOverlay(null);
    close();
    renderAccountBar();
    render();
    await showAuthGate(false);
    await loadAllData();
    api.connectEvents();
    renderAccountBar();
    render();
  };

  bd.querySelector('#acc-logout').onclick = async () => {
    flushMutations();
    await api.logout();
    setUser(null);
    resetData();
    setOverlay(null);
    close();
    renderAccountBar();
    render();
    await showAuthGate(false);
    await loadAllData();
    api.connectEvents();
    renderAccountBar();
    render();
  };
}

function openAccountModal() {
  openSettingsModal('account');
}

  return { renderAccountBar, showAuthGate, showPasswordChangeGate, openAccountModal };
}
