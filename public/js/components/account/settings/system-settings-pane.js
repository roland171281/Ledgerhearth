'use strict';

/**
 * System settings tab behavior for the account modal.
 */

import { systemPaneHtml } from './system-pane-html.js';

/** Installs the lazy system settings pane renderer and its actions. */
export function installSystemSettingsPane(__ctx, __lc) {
  
    
      __lc.renderSystem = async () => {
        const pane = __lc.bd.querySelector('#system-pane');
        pane.innerHTML = systemPaneHtml(__ctx.tr);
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
          return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(__ctx.i18n.getLocale());
        };
        const renderUpdate = (update, commands, database) => {
          updateEl.innerHTML = '';
          if (!update) {
            updateEl.textContent = __ctx.tr('Noch nicht geprüft.');
            return;
          }
          if (update.enabled === false) {
            updateEl.textContent = __ctx.tr('Update-Prüfung ist deaktiviert.');
            return;
          }
          if (update.error) {
            updateEl.textContent = __ctx.tr('Update-Prüfung fehlgeschlagen:') + ' ' + update.error;
            return;
          }
          const latest = update.latest;
          if (!latest) {
            updateEl.textContent = __ctx.tr('Keine Version gefunden.');
            return;
          }
          const head = document.createElement('div');
          head.className = 'system-update-head';
          const version = document.createElement('strong');
          version.dataset.testid = 'system-latest-version';
          version.textContent = `${__ctx.tr('Neueste Version')}: ${latest.tag || latest.version}`;
          const state = document.createElement('span');
          state.dataset.testid = 'system-update-available';
          state.className = 'admin-badge ' + (update.updateAvailable ? 'status active' : 'status');
          state.textContent = update.updateAvailable ? __ctx.tr('Update verfügbar') : __ctx.tr('Aktuell');
          head.append(version, state);
          updateEl.appendChild(head);
    
          const notes = document.createElement('pre');
          notes.className = 'system-release-notes';
          notes.dataset.testid = 'system-release-notes';
          notes.textContent = latest.body || __ctx.tr('Keine Release Notes');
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
          action.textContent = __ctx.tr('Upgrade auf {tag} starten', { tag: latest.tag || latest.version });
          updateEl.appendChild(action);
    
          const isTransient = (err) => !err.status || err.status >= 500;
          const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          let pollAttempts = 0;
          const poll = async () => {
            try {
              const res = await __ctx.api.getUpgradeStatus();
              pollAttempts = 0;
              const job = res.job;
              if (!job) {
                status.textContent = __ctx.tr('Kein Upgrade aktiv.');
                return;
              }
              const lines = [`${__ctx.tr('Upgrade-Status')}: ${job.state}`];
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
                    status.textContent = __ctx.i18n.errorMessage(err) || __ctx.tr('Upgrade-Status konnte nicht geladen werden');
                    return;
                  }
                  status.textContent = __ctx.tr('Server startet neu…');
                  await wait(2000);
                }
              }
              status.textContent = __ctx.tr('Server ist noch nicht erreichbar.');
            } catch (err) {
              pollAttempts++;
              if (isTransient(err) && pollAttempts <= 60) {
                action.disabled = true;
                status.textContent = __ctx.tr('Server startet neu…');
                setTimeout(poll, 2000);
                return;
              }
              status.textContent = __ctx.i18n.errorMessage(err) || __ctx.tr('Upgrade-Status konnte nicht geladen werden');
            }
          };
    
          action.onclick = async () => {
            const password = await __ctx.askPassword({
              title: __ctx.tr('Upgrade bestätigen'),
              hint: __ctx.tr('Bitte das aktuelle Passwort eingeben. Das Upgrade startet danach auf dem Host.'),
            });
            if (!password) return;
            action.disabled = true;
            status.textContent = __ctx.tr('Upgrade wird gestartet…');
            try {
              await __ctx.api.startUpgrade({ to: latest.tag, mode, password });
              await poll();
            } catch (err) {
              status.textContent = __ctx.i18n.errorMessage(err) || __ctx.tr('Upgrade konnte nicht gestartet werden');
              action.disabled = false;
            }
          };
        };
        const renderHistory = (data) => {
          history.innerHTML = '';
          const backup = data.lastBackup;
          if (backup) {
            addRow(history, __ctx.tr('Letzter Backup'),
              `${formatDate(backup.createdAt)} · ${backup.kind || '—'} · ${backup.fromAppVersion || '—'} · ${backup.verified ? __ctx.tr('Verifiziert') : __ctx.tr('Nicht verifiziert')}`,
              'system-last-backup');
          } else {
            addRow(history, __ctx.tr('Letzter Backup'), __ctx.tr('Noch kein Backup'), 'system-last-backup');
          }
          const upgrade = data.lastUpgrade;
          if (upgrade) {
            const range = `${upgrade.fromCommit ? String(upgrade.fromCommit).slice(0, 12) : '—'} → ${upgrade.toCommit ? String(upgrade.toCommit).slice(0, 12) : '—'}`;
            addRow(history, __ctx.tr('Letztes Upgrade'),
              `${formatDate(upgrade.at)} · ${upgrade.action || '—'} · ${range}${upgrade.incomplete ? ` · ${__ctx.tr('Unvollständig')}` : ''}${upgrade.error ? ` · ${upgrade.error}` : ''}`,
              'system-last-upgrade');
          } else {
            addRow(history, __ctx.tr('Letztes Upgrade'), __ctx.tr('Noch kein Upgrade'), 'system-last-upgrade');
          }
        };
        const load = async ({ throwOnError = false } = {}) => {
          info.textContent = __ctx.tr('Lade…');
          history.textContent = __ctx.tr('Lade…');
          try {
            const data = await __ctx.api.getSystem();
            const v = data.version || {};
            currentDatabase = v.database;
            if (data.backupDir) backupDirInput.value = data.backupDir;
            const build = v.buildTime ? new Date(v.buildTime) : null;
            const buildText = build && !Number.isNaN(build.getTime())
              ? build.toLocaleString(__ctx.i18n.getLocale())
              : (v.buildTime || '—');
            info.innerHTML = '';
            addRow(info, __ctx.tr('App-Version'), `v${v.appVersion || '—'}`, 'system-app-version');
            addRow(info, __ctx.tr('Schema-Version'), v.schemaVersion ? `${v.schemaVersion} / ${v.latestSchemaVersion}` : __ctx.tr('Unbekannt'), 'system-schema-version');
            addRow(info, __ctx.tr('Commit'), v.commit || '—', 'system-commit');
            addRow(info, __ctx.tr('Build'), buildText, 'system-build');
            addRow(info, __ctx.tr('Datenbank'), v.database === 'pg' ? 'PostgreSQL' : 'PGlite', 'system-database');
            addRow(info, __ctx.tr('Kompatibel'), v.compatible === null ? __ctx.tr('Unbekannt') : (v.compatible ? __ctx.tr('Ja') : __ctx.tr('Nein')), 'system-compatible');
            renderUpdate(data.update, data.upgradeCommands, v.database);
            renderHistory(data);
          } catch (err) {
            info.textContent = __ctx.i18n.errorMessage(err) || __ctx.tr('Systeminformationen konnten nicht geladen werden');
            history.textContent = '—';
            if (throwOnError) throw err;
          }
        };
        backupSave.onclick = async () => {
          backupStatus.textContent = '';
          try {
            const res = await __ctx.api.updateSystemSettings({ backupDir: backupDirInput.value.trim() });
            backupDirInput.value = res.backupDir || backupDirInput.value;
            backupStatus.textContent = __ctx.tr('Backup-Verzeichnis gespeichert');
          } catch (err) {
            backupStatus.textContent = __ctx.i18n.errorMessage(err) || __ctx.tr('Backup-Verzeichnis konnte nicht gespeichert werden');
          }
        };
        backupNow.onclick = async () => {
          const password = await __ctx.askPassword({
            title: __ctx.tr('Backup bestätigen'),
            hint: __ctx.tr('Bitte das aktuelle Passwort eingeben. Das Backup wird auf dem Host erstellt.'),
          });
          if (!password) return;
          backupNow.disabled = true;
          backupStatus.textContent = __ctx.tr('Backup wird erstellt…');
          const isTransient = (err) => !err.status || err.status >= 500;
          const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          const poll = async (attempt = 0) => {
            try {
              const res = await __ctx.api.getBackupStatus();
              const job = res.job;
              if (!job || (job.action && job.action !== 'backup')) {
                backupNow.disabled = false;
                await load();
                return;
              }
              if (job) {
                const lines = [`${__ctx.tr('Backup-Status')}: ${job.state}`];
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
                backupStatus.textContent = __ctx.tr('Server startet neu…');
                await wait(2000);
                await poll(attempt + 1);
                return;
              }
              backupStatus.textContent = __ctx.i18n.errorMessage(err) || __ctx.tr('Backup-Status konnte nicht geladen werden');
              backupNow.disabled = false;
            }
          };
          try {
            await __ctx.api.startBackup({ mode: currentDatabase === 'pg' ? 'podman' : 'local', password });
            await poll();
          } catch (err) {
            backupStatus.textContent = __ctx.i18n.errorMessage(err) || __ctx.tr('Backup konnte nicht gestartet werden');
            backupNow.disabled = false;
          }
        };
        refreshBtn.onclick = load;
        checkBtn.onclick = async () => {
          checkBtn.disabled = true;
          const old = checkBtn.textContent;
          checkBtn.textContent = __ctx.tr('Prüfe…');
          try {
            await __ctx.api.checkUpdates();
            await load();
          } catch (err) {
            updateEl.textContent = __ctx.i18n.errorMessage(err) || __ctx.tr('Update-Prüfung fehlgeschlagen');
          } finally {
            checkBtn.disabled = false;
            checkBtn.textContent = old;
          }
        };
        await load();
      };
  
}
