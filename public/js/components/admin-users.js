'use strict';

import { api } from '../core/api.js';
import { tr, i18n, fmtTime } from '../core/format.js';
import { askConfirm } from './modals.js';

function askPassword({ title, hint }) {
  return new Promise((resolve) => {
    document.querySelector('.admin-prompt-backdrop')?.remove();
    const bd = document.createElement('div');
    bd.className = 'confirm-backdrop admin-prompt-backdrop';
    bd.innerHTML = `
      <form class="confirm-box admin-prompt">
        <h3></h3>
        <div class="admin-prompt-hint"></div>
        <input type="password" id="admin-prompt-password" autocomplete="new-password" required />
        <div class="confirm-btns">
          <button type="button" class="c-no">${tr('Abbrechen')}</button>
          <button type="submit" class="c-yes">${tr('Speichern')}</button>
        </div>
      </form>
    `;
    bd.querySelector('h3').textContent = title;
    bd.querySelector('.admin-prompt-hint').textContent = hint;
    document.body.appendChild(bd);
    const close = (value) => { bd.remove(); resolve(value); };
    bd.querySelector('.c-no').onclick = () => close(null);
    bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(null); });
    bd.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const value = bd.querySelector('#admin-prompt-password').value;
      if (!value) return;
      close(value);
    };
    bd.querySelector('#admin-prompt-password').focus();
  });
}

export function createAdminUsersUI({ getUser }) {
  function openAdminModal() {
    document.querySelector('.admin-backdrop')?.remove();
    const bd = document.createElement('div');
    bd.className = 'confirm-backdrop account-backdrop admin-backdrop';
    bd.innerHTML = `
      <div class="account-box admin-box">
        <div class="account-head">
          <h3>${tr('Benutzerverwaltung')}</h3>
          <button class="acc-close" title="${tr('Schließen')}">✕</button>
        </div>
        <div class="admin-msg" id="admin-msg"></div>
        <section class="acc-section">
          <h4>${tr('Benutzer anlegen')}</h4>
          <form class="admin-create" id="admin-create">
            <input id="admin-new-username" placeholder="${tr('Benutzername')}" autocomplete="off" required />
            <input id="admin-new-display" placeholder="${tr('Anzeigename (optional)')}" autocomplete="off" />
            <input id="admin-new-password" type="password" placeholder="${tr('Temporäres Passwort')}" autocomplete="new-password" required />
            <button type="submit">${tr('Anlegen')}</button>
          </form>
          <div class="admin-hint">${tr('Das temporäre Passwort muss beim ersten Login geändert werden.')}</div>
        </section>
        <section class="acc-section">
          <h4>${tr('Benutzer')}</h4>
          <div class="admin-list" id="admin-list">${tr('Lade…')}</div>
        </section>
        <section class="acc-section">
          <button type="button" class="admin-audit-toggle" id="admin-audit-toggle">${tr('Audit-Log anzeigen')}</button>
          <div class="admin-audit" id="admin-audit" hidden></div>
        </section>
      </div>
    `;
    document.body.appendChild(bd);
    const close = () => bd.remove();
    bd.querySelector('.acc-close').onclick = close;
    bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });

    const msg = bd.querySelector('#admin-msg');
    const listEl = bd.querySelector('#admin-list');
    const auditEl = bd.querySelector('#admin-audit');
    let users = [];

    const showMsg = (text, kind = '') => {
      msg.textContent = text;
      msg.className = 'admin-msg' + (kind ? ` ${kind}` : '');
    };
    const fail = (err) => showMsg(i18n.errorMessage(err) || tr('Aktion fehlgeschlagen'), 'error');

    const load = async () => {
      try {
        const res = await api.listUsers();
        users = res.users || [];
        renderList();
      } catch (err) {
        listEl.textContent = i18n.errorMessage(err);
      }
    };

    const renderList = () => {
      const me = getUser();
      const activeAdmins = users.filter((u) => u.role === 'admin' && u.is_active).length;
      listEl.innerHTML = '';
      for (const u of users) {
        const isSelf = me && me.id === u.id;
        const lastAdmin = u.role === 'admin' && u.is_active && activeAdmins <= 1;
        const row = document.createElement('div');
        row.className = 'admin-user' + (u.is_active ? '' : ' inactive');
        row.dataset.userId = u.id;
        row.innerHTML = `
          <div class="admin-user-main">
            <strong class="admin-user-name"></strong>
            <span class="admin-user-handle"></span>
            <span class="admin-badge role"></span>
            <span class="admin-badge status"></span>
            <span class="admin-user-meta"></span>
          </div>
          <div class="admin-user-actions">
            <select class="admin-role" title="${tr('Rolle ändern')}">
              <option value="member">${tr('Member')}</option>
              <option value="admin">${tr('Admin')}</option>
            </select>
            <button type="button" data-act="reset">${tr('Passwort zurücksetzen')}</button>
            <button type="button" data-act="sessions">${tr('Sessions beenden')}</button>
            <button type="button" data-act="tokens">${tr('Tokens widerrufen')}</button>
            <button type="button" data-act="toggle">${u.is_active ? tr('Deaktivieren') : tr('Aktivieren')}</button>
            <button type="button" class="danger" data-act="delete">${tr('Löschen')}</button>
          </div>
        `;
        row.querySelector('.admin-user-name').textContent = u.display_name || u.username;
        row.querySelector('.admin-user-handle').textContent = '@' + u.username;
        row.querySelector('.admin-badge.role').textContent = u.role === 'admin' ? tr('Admin') : tr('Member');
        const status = row.querySelector('.admin-badge.status');
        status.textContent = u.is_active ? tr('Aktiv') : tr('Deaktiviert');
        status.classList.add(u.is_active ? 'active' : 'inactive');
        row.querySelector('.admin-user-meta').textContent = `${u.auth_source || 'local'} · ${u.last_login_at ? tr('zuletzt') + ' ' + fmtTime(u.last_login_at) : tr('noch nie angemeldet')}`;
        const role = row.querySelector('.admin-role');
        role.value = u.role;
        role.disabled = isSelf || lastAdmin;
        if (isSelf || lastAdmin) role.title = isSelf ? tr('Die eigene Rolle kann nicht geändert werden') : tr('Der letzte Admin kann nicht degradiert werden');
        const setDisabled = (act, disabled, title) => {
          const b = row.querySelector(`[data-act="${act}"]`);
          if (!b) return;
          b.disabled = disabled;
          if (title) b.title = title;
        };
        setDisabled('reset', isSelf, isSelf ? tr('Das eigene Passwort bitte über das Konto ändern') : '');
        setDisabled('sessions', isSelf, isSelf ? tr('Die eigene Session bitte über das Konto abmelden') : '');
        setDisabled('toggle', isSelf || (lastAdmin && u.is_active), isSelf ? tr('Du kannst dich nicht selbst deaktivieren') : '');
        setDisabled('delete', isSelf || lastAdmin, isSelf ? tr('Du kannst dich nicht selbst löschen') : tr('Der letzte Admin kann nicht gelöscht werden'));
        listEl.appendChild(row);
      }
    };

    listEl.addEventListener('change', async (e) => {
      const role = e.target.closest('.admin-role');
      if (!role) return;
      const row = role.closest('.admin-user');
      try {
        await api.updateUser(row.dataset.userId, { role: role.value });
        showMsg(tr('Rolle aktualisiert'), 'ok');
        await load();
      } catch (err) {
        fail(err);
        await load();
      }
    });

    listEl.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const row = btn.closest('.admin-user');
      const id = row.dataset.userId;
      const user = users.find((u) => u.id === id);
      if (!user) return;
      const act = btn.dataset.act;
      try {
        if (act === 'toggle') {
          await api.updateUser(id, { isActive: !user.is_active });
          showMsg(user.is_active ? tr('Benutzer deaktiviert') : tr('Benutzer aktiviert'), 'ok');
          await load();
          return;
        }
        if (act === 'sessions') {
          await api.revokeUserSessions(id);
          showMsg(tr('Sessions beendet'), 'ok');
          return;
        }
        if (act === 'tokens') {
          const res = await api.revokeUserTokens(id);
          showMsg(tr('{count} Token(s) widerrufen', { count: res.count || 0 }), 'ok');
          return;
        }
        if (act === 'reset') {
          const pw = await askPassword({
            title: tr('Passwort zurücksetzen'),
            hint: tr('Der Benutzer muss das neue Passwort beim nächsten Login ändern.'),
          });
          if (!pw) return;
          await api.resetUserPassword(id, pw);
          showMsg(tr('Passwort zurückgesetzt; Sessions und Tokens wurden beendet.'), 'ok');
          return;
        }
        if (act === 'delete') {
          askConfirm(
            tr('Benutzer „{user}“ wirklich löschen? Aufgaben und Historie bleiben erhalten.', { user: user.username }),
            async () => {
              try {
                await api.deleteUser(id);
                showMsg(tr('Benutzer gelöscht'), 'ok');
                await load();
              } catch (err) {
                fail(err);
              }
            },
            tr('Löschen')
          );
        }
      } catch (err) {
        fail(err);
      }
    });

    bd.querySelector('#admin-create').onsubmit = async (e) => {
      e.preventDefault();
      const username = bd.querySelector('#admin-new-username').value.trim();
      const displayName = bd.querySelector('#admin-new-display').value.trim();
      const password = bd.querySelector('#admin-new-password').value;
      try {
        await api.createUser({ username, displayName, password });
        bd.querySelector('#admin-new-username').value = '';
        bd.querySelector('#admin-new-display').value = '';
        bd.querySelector('#admin-new-password').value = '';
        showMsg(tr('Benutzer angelegt; das Passwort muss beim ersten Login geändert werden.'), 'ok');
        await load();
      } catch (err) {
        fail(err);
      }
    };

    bd.querySelector('#admin-audit-toggle').onclick = async () => {
      if (!auditEl.hidden) { auditEl.hidden = true; return; }
      try {
        const res = await api.listAudit(100);
        auditEl.innerHTML = '';
        if (!(res.entries || []).length) {
          auditEl.innerHTML = `<div class="c-empty">${tr('Noch keine Einträge')}</div>`;
        } else {
          for (const entry of res.entries) {
            const row = document.createElement('div');
            row.className = 'admin-audit-row';
            const who = entry.actorUsername || '—';
            const target = entry.targetUsername ? ` → ${entry.targetUsername}` : '';
            const when = fmtTime(entry.createdAt);
            row.textContent = `${when} · ${who}${target} · ${entry.action}`;
            auditEl.appendChild(row);
          }
        }
        auditEl.hidden = false;
      } catch (err) {
        auditEl.textContent = i18n.errorMessage(err);
        auditEl.hidden = false;
      }
    };

    load();
  }

  return { openAdminModal };
}
