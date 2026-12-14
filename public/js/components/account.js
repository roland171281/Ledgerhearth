'use strict';

import { api } from '../core/api.js';

import { $, tr, i18n, fmtTime } from '../core/format.js';
import { iconSvg } from '../core/icons.js';
import { createAdminUsersUI, askPassword } from './admin-users.js';
import { THEMES } from '../core/themes.js';
import { FONT_SIZES } from '../core/font-size.js';

export function createAccountUI({
  getUser, setUser, render, applyUserPreferences, applyTheme, setFontSize, effectiveAccent, setAccent,
  loadAllData, flushMutations, setOverlay, resetData, openShortcutHelp,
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

  const help = document.createElement('button');
  help.type = 'button';
  help.className = 'acc-btn acc-help-btn';
  help.innerHTML = iconSvg('keyboard', 'icon-help');
  help.title = tr('Tastenkürzel (?)');
  help.setAttribute('aria-label', tr('Tastenkürzel'));
  help.setAttribute('aria-haspopup', 'dialog');
  help.setAttribute('aria-keyshortcuts', '?');
  help.id = 'shortcut-help-btn';
  help.dataset.testid = 'shortcut-help-btn';
  help.onclick = () => openShortcutHelp();

  bar.append(name, btn, help);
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
        <div class="settings-footer-left">
          ${api.hasElectronBridge?.() ? `<button id="acc-server">${tr('Server-URL ändern')}</button>` : ''}
          <button id="acc-logout" class="danger">${tr('Abmelden')}</button>
        </div>
        <button type="button" id="acc-close-footer" class="acc-btn">${tr('Schließen')}</button>
      </div>
    </div>
  `;
  document.body.appendChild(bd);
  const close = () => bd.remove();
  bd.querySelector('.acc-close').onclick = close;
  bd.querySelector('#acc-close-footer').onclick = close;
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
      </div>
      <div class="acc-section">
        <h4>${tr('Updates')}</h4>
        <div class="system-update-actions">
          <button type="button" class="acc-btn" id="system-update-check">${tr('Nach Update suchen')}</button>
          <button type="button" class="acc-btn" id="system-refresh">${tr('Aktualisieren')}</button>
        </div>
        <div class="system-update" id="system-update">${tr('Noch nicht geprüft.')}</div>
        <div class="admin-hint">${tr('Upgrade-Befehle werden nur angezeigt, nie aus der App ausgeführt.')}</div>
      </div>
      <div class="acc-section">
        <h4>${tr('Letzter Backup und letztes Upgrade')}</h4>
        <div class="settings-account-info" id="system-history">${tr('Lade…')}</div>
      </div>
      <div class="acc-section">
        <h4>${tr('Backup')}</h4>
        <div class="system-backup-row">
          <input id="system-backup-dir" data-testid="system-backup-dir" placeholder="${tr('Backup-Verzeichnis (absolut)')}" autocomplete="off" spellcheck="false" />
          <button type="button" class="acc-btn" id="system-backup-save">${tr('Speichern')}</button>
          <button type="button" class="acc-btn" id="system-backup-now" data-testid="system-backup-now">${tr('Backup jetzt erstellen')}</button>
        </div>
        <div class="system-upgrade-status" id="system-backup-status" data-testid="system-backup-status"></div>
        <div class="admin-hint">${tr('Das Backup wird auf dem Host im angegebenen Verzeichnis abgelegt.')}</div>
      </div>
    `;
    const info = pane.querySelector('#system-info');
    const history = pane.querySelector('#system-history');
    const updateEl = pane.querySelector('#system-update');
    const checkBtn = pane.querySelector('#system-update-check');
    const refreshBtn = pane.querySelector('#system-refresh');
    const backupDirInput = pane.querySelector('#system-backup-dir');
    const backupSave = pane.querySelector('#system-backup-save');
    const backupNow = pane.querySelector('#system-backup-now');
    const backupStatus = pane.querySelector('#system-backup-status');
    let currentDatabase = null;

    const addRow = (container, label, value, testid) => {
      const row = document.createElement('div');
      const key = document.createElement('span');
      key.textContent = label;
      const val = document.createElement('strong');
      val.textContent = value;
      if (testid) val.dataset.testid = testid;
      row.append(key, val);
      container.appendChild(row);
    };
    const formatDate = (value) => {
      if (!value) return '—';
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(i18n.getLocale());
    };
    const renderUpdate = (update, commands, database) => {
      updateEl.innerHTML = '';
      if (!update) {
        updateEl.textContent = tr('Noch nicht geprüft.');
        return;
      }
      if (update.enabled === false) {
        updateEl.textContent = tr('Update-Prüfung ist deaktiviert.');
        return;
      }
      if (update.error) {
        updateEl.textContent = tr('Update-Prüfung fehlgeschlagen:') + ' ' + update.error;
        return;
      }
      const latest = update.latest;
      if (!latest) {
        updateEl.textContent = tr('Keine Version gefunden.');
        return;
      }
      const head = document.createElement('div');
      head.className = 'system-update-head';
      const version = document.createElement('strong');
      version.dataset.testid = 'system-latest-version';
      version.textContent = `${tr('Neueste Version')}: ${latest.tag || latest.version}`;
      const state = document.createElement('span');
      state.dataset.testid = 'system-update-available';
      state.className = 'admin-badge ' + (update.updateAvailable ? 'status active' : 'status');
      state.textContent = update.updateAvailable ? tr('Update verfügbar') : tr('Aktuell');
      head.append(version, state);
      updateEl.appendChild(head);

      const notes = document.createElement('pre');
      notes.className = 'system-release-notes';
      notes.dataset.testid = 'system-release-notes';
      notes.textContent = latest.body || tr('Keine Release Notes');
      updateEl.appendChild(notes);

      const command = document.createElement('code');
      command.className = 'system-command';
      command.dataset.testid = 'system-upgrade-command';
      const mode = database === 'pg' ? 'podman' : 'local';
      const template = (commands && commands[mode]) || '';
      command.textContent = template.replace('<tag>', latest.tag || latest.version || '<tag>');
      updateEl.appendChild(command);

      const status = document.createElement('div');
      status.className = 'system-upgrade-status';
      status.dataset.testid = 'system-upgrade-status';
      updateEl.appendChild(status);

      if (!update.updateAvailable) return;
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'acc-btn';
      action.id = 'system-upgrade-now';
      action.dataset.testid = 'system-upgrade-now';
      action.textContent = tr('Upgrade auf {tag} starten', { tag: latest.tag || latest.version });
      updateEl.appendChild(action);

      const isTransient = (err) => !err.status || err.status >= 500;
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      let pollAttempts = 0;
      const poll = async () => {
        try {
          const res = await api.getUpgradeStatus();
          pollAttempts = 0;
          const job = res.job;
          if (!job) {
            status.textContent = tr('Kein Upgrade aktiv.');
            return;
          }
          const lines = [`${tr('Upgrade-Status')}: ${job.state}`];
          if (job.error) lines.push(job.error);
          if (job.logTail) lines.push(job.logTail);
          status.textContent = lines.join('\n');
          if (job.state === 'running') {
            action.disabled = true;
            setTimeout(poll, 2000);
            return;
          }
          // The upgrade restarts the server before the helper reports success.
          for (let i = 0; i < 60; i++) {
            try {
              await load({ throwOnError: true });
              return;
            } catch (err) {
              if (!isTransient(err)) {
                status.textContent = i18n.errorMessage(err) || tr('Upgrade-Status konnte nicht geladen werden');
                return;
              }
              status.textContent = tr('Server startet neu…');
              await wait(2000);
            }
          }
          status.textContent = tr('Server ist noch nicht erreichbar.');
        } catch (err) {
          pollAttempts++;
          if (isTransient(err) && pollAttempts <= 60) {
            action.disabled = true;
            status.textContent = tr('Server startet neu…');
            setTimeout(poll, 2000);
            return;
          }
          status.textContent = i18n.errorMessage(err) || tr('Upgrade-Status konnte nicht geladen werden');
        }
      };

      action.onclick = async () => {
        const password = await askPassword({
          title: tr('Upgrade bestätigen'),
          hint: tr('Bitte das aktuelle Passwort eingeben. Das Upgrade startet danach auf dem Host.'),
        });
        if (!password) return;
        action.disabled = true;
        status.textContent = tr('Upgrade wird gestartet…');
        try {
          await api.startUpgrade({ to: latest.tag, mode, password });
          await poll();
        } catch (err) {
          status.textContent = i18n.errorMessage(err) || tr('Upgrade konnte nicht gestartet werden');
          action.disabled = false;
        }
      };
    };
    const renderHistory = (data) => {
      history.innerHTML = '';
      const backup = data.lastBackup;
      if (backup) {
        addRow(history, tr('Letzter Backup'),
          `${formatDate(backup.createdAt)} · ${backup.kind || '—'} · ${backup.fromAppVersion || '—'} · ${backup.verified ? tr('Verifiziert') : tr('Nicht verifiziert')}`,
          'system-last-backup');
      } else {
        addRow(history, tr('Letzter Backup'), tr('Noch kein Backup'), 'system-last-backup');
      }
      const upgrade = data.lastUpgrade;
      if (upgrade) {
        const range = `${upgrade.fromCommit ? String(upgrade.fromCommit).slice(0, 12) : '—'} → ${upgrade.toCommit ? String(upgrade.toCommit).slice(0, 12) : '—'}`;
        addRow(history, tr('Letztes Upgrade'),
          `${formatDate(upgrade.at)} · ${upgrade.action || '—'} · ${range}${upgrade.incomplete ? ` · ${tr('Unvollständig')}` : ''}${upgrade.error ? ` · ${upgrade.error}` : ''}`,
          'system-last-upgrade');
      } else {
        addRow(history, tr('Letztes Upgrade'), tr('Noch kein Upgrade'), 'system-last-upgrade');
      }
    };
    const load = async ({ throwOnError = false } = {}) => {
      info.textContent = tr('Lade…');
      history.textContent = tr('Lade…');
      try {
        const data = await api.getSystem();
        const v = data.version || {};
        currentDatabase = v.database;
        if (data.backupDir) backupDirInput.value = data.backupDir;
        const build = v.buildTime ? new Date(v.buildTime) : null;
        const buildText = build && !Number.isNaN(build.getTime())
          ? build.toLocaleString(i18n.getLocale())
          : (v.buildTime || '—');
        info.innerHTML = '';
        addRow(info, tr('App-Version'), `v${v.appVersion || '—'}`, 'system-app-version');
        addRow(info, tr('Schema-Version'), v.schemaVersion ? `${v.schemaVersion} / ${v.latestSchemaVersion}` : tr('Unbekannt'), 'system-schema-version');
        addRow(info, tr('Commit'), v.commit || '—', 'system-commit');
        addRow(info, tr('Build'), buildText, 'system-build');
        addRow(info, tr('Datenbank'), v.database === 'pg' ? 'PostgreSQL' : 'PGlite', 'system-database');
        addRow(info, tr('Kompatibel'), v.compatible === null ? tr('Unbekannt') : (v.compatible ? tr('Ja') : tr('Nein')), 'system-compatible');
        renderUpdate(data.update, data.upgradeCommands, v.database);
        renderHistory(data);
      } catch (err) {
        info.textContent = i18n.errorMessage(err) || tr('Systeminformationen konnten nicht geladen werden');
        history.textContent = '—';
        if (throwOnError) throw err;
      }
    };
    backupSave.onclick = async () => {
      backupStatus.textContent = '';
      try {
        const res = await api.updateSystemSettings({ backupDir: backupDirInput.value.trim() });
        backupDirInput.value = res.backupDir || backupDirInput.value;
        backupStatus.textContent = tr('Backup-Verzeichnis gespeichert');
      } catch (err) {
        backupStatus.textContent = i18n.errorMessage(err) || tr('Backup-Verzeichnis konnte nicht gespeichert werden');
      }
    };
    backupNow.onclick = async () => {
      const password = await askPassword({
        title: tr('Backup bestätigen'),
        hint: tr('Bitte das aktuelle Passwort eingeben. Das Backup wird auf dem Host erstellt.'),
      });
      if (!password) return;
      backupNow.disabled = true;
      backupStatus.textContent = tr('Backup wird erstellt…');
      const isTransient = (err) => !err.status || err.status >= 500;
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const poll = async (attempt = 0) => {
        try {
          const res = await api.getBackupStatus();
          const job = res.job;
          if (!job || (job.action && job.action !== 'backup')) {
            backupNow.disabled = false;
            await load();
            return;
          }
          if (job) {
            const lines = [`${tr('Backup-Status')}: ${job.state}`];
            if (job.error) lines.push(job.error);
            if (job.logTail) lines.push(job.logTail);
            backupStatus.textContent = lines.join('\n');
            if (job.state === 'running') {
              setTimeout(() => poll(0), 2000);
              return;
            }
          }
          backupNow.disabled = false;
          await load();
        } catch (err) {
          if (isTransient(err) && attempt < 60) {
            backupStatus.textContent = tr('Server startet neu…');
            await wait(2000);
            await poll(attempt + 1);
            return;
          }
          backupStatus.textContent = i18n.errorMessage(err) || tr('Backup-Status konnte nicht geladen werden');
          backupNow.disabled = false;
        }
      };
      try {
        await api.startBackup({ mode: currentDatabase === 'pg' ? 'podman' : 'local', password });
        await poll();
      } catch (err) {
        backupStatus.textContent = i18n.errorMessage(err) || tr('Backup konnte nicht gestartet werden');
        backupNow.disabled = false;
      }
    };
    refreshBtn.onclick = load;
    checkBtn.onclick = async () => {
      checkBtn.disabled = true;
      const old = checkBtn.textContent;
      checkBtn.textContent = tr('Prüfe…');
      try {
        await api.checkUpdates();
        await load();
      } catch (err) {
        updateEl.textContent = i18n.errorMessage(err) || tr('Update-Prüfung fehlgeschlagen');
      } finally {
        checkBtn.disabled = false;
        checkBtn.textContent = old;
      }
    };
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
