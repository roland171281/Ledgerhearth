'use strict';

/**
 * System settings pane template.
 */

/** Builds the system tab HTML with translated labels. */
export function systemPaneHtml(tr) {
  return `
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
}
