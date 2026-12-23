'use strict';

/**
 * Factory module createAccountUI: functions (account-fn-01).
 */

export function installAccountFn01(__ctx) {
  
  /* ---------- Auth & Account ---------- */
  function renderAccountBar() {
    const bar = __ctx.$('#account-bar');
    if (!bar) return;
    if (!__ctx.getUser()) {
      bar.innerHTML = '';
      return;
    }
    bar.innerHTML = '';
    const name = document.createElement('span');
    name.className = 'acc-user';
    name.innerHTML = `${__ctx.iconSvg('user-round', 'icon-account')}<span class="acc-user-label"></span>`;
    name.querySelector('.acc-user-label').textContent = __ctx.getUser().display_name || __ctx.getUser().username;
    name.title = '@' + __ctx.getUser().username;
    const btn = document.createElement('button');
    btn.className = 'acc-btn';
    btn.textContent = __ctx.tr('Konto');
    btn.dataset.testid = 'account-btn';
    btn.onclick = __ctx.openAccountModal;
  
    const help = document.createElement('button');
    help.type = 'button';
    help.className = 'acc-btn acc-help-btn';
    help.innerHTML = __ctx.iconSvg('keyboard', 'icon-help');
    help.title = __ctx.tr('Tastenkürzel (?)');
    help.setAttribute('aria-label', __ctx.tr('Tastenkürzel'));
    help.setAttribute('aria-haspopup', 'dialog');
    help.setAttribute('aria-keyshortcuts', '?');
    help.id = 'shortcut-help-btn';
    help.dataset.testid = 'shortcut-help-btn';
    help.onclick = () => __ctx.openShortcutHelp();
  
    bar.append(name, btn, help);
  }
  
  
  
  function showAuthGate(needsSetup) {
    return new Promise((resolve) => {
      document.querySelector('.auth-backdrop')?.remove();
      const bd = document.createElement('div');
      bd.className = 'auth-backdrop';
      bd.innerHTML = `
        <form class="auth-card">
          <h2>${needsSetup ? __ctx.tr('Ersteinrichtung') : __ctx.tr('Anmeldung')}</h2>
          <div class="auth-sub">${needsSetup
            ? __ctx.tr('Ersten Benutzer für diese Ledgerhearth-Instanz anlegen.')
            : __ctx.tr('Bitte mit deinem Konto anmelden.')}</div>
          <label>${__ctx.tr('Benutzername')}
            <input id="auth-user" autocomplete="username" required />
          </label>
          ${needsSetup ? `<label>${__ctx.tr('Anzeigename (optional)')}<input id="auth-display" /></label>` : ''}
          <label>${__ctx.tr('Passwort')}
            <input id="auth-pass" type="password" autocomplete="${needsSetup ? 'new-password' : 'current-password'}" required />
          </label>
          <div class="auth-err" id="auth-err"></div>
          <button type="submit" class="auth-submit">${needsSetup ? __ctx.tr('Benutzer anlegen & starten') : __ctx.tr('Anmelden')}</button>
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
            ? await __ctx.api.setupFirstUser(username, password, displayName)
            : await __ctx.api.login(username, password);
          __ctx.setUser(res.user);
          __ctx.applyUserPreferences(__ctx.getUser());
          bd.remove();
          if (res.user && res.user.must_change_password) {
            resolve(await __ctx.showPasswordChangeGate(res.user, { oldPassword: password }));
            return;
          }
          resolve(__ctx.getUser());
        } catch (err) {
          errEl.textContent = __ctx.i18n.errorMessage(err) || __ctx.tr('Anmeldung fehlgeschlagen');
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
          <h2>${__ctx.tr('Passwort ändern')}</h2>
          <div class="auth-sub">${__ctx.tr('Dein temporäres Passwort muss vor der weiteren Nutzung geändert werden.')}</div>
          <label>${__ctx.tr('Aktuelles Passwort')}
            <input id="pc-old" type="password" autocomplete="current-password" required />
          </label>
          <label>${__ctx.tr('Neues Passwort')}
            <input id="pc-new" type="password" autocomplete="new-password" required />
          </label>
          <label>${__ctx.tr('Neues Passwort wiederholen')}
            <input id="pc-repeat" type="password" autocomplete="new-password" required />
          </label>
          <div class="auth-err" id="pc-err"></div>
          <button type="submit" class="auth-submit">${__ctx.tr('Passwort speichern')}</button>
          <button type="button" class="auth-secondary" id="pc-logout">${__ctx.tr('Abmelden')}</button>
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
          errEl.textContent = __ctx.tr('Die Passwörter stimmen nicht überein');
          return;
        }
        try {
          const res = await __ctx.api.changePassword(oldValue, next);
          __ctx.setUser(res.user);
          __ctx.applyUserPreferences(res.user);
          bd.remove();
          resolve(res.user);
        } catch (err) {
          errEl.textContent = __ctx.i18n.errorMessage(err) || __ctx.tr('Passwort konnte nicht geändert werden');
        }
      };
      bd.querySelector('#pc-logout').onclick = async () => {
        await __ctx.api.logout();
        __ctx.setUser(null);
        bd.remove();
        resolve(await __ctx.showAuthGate(false));
      };
    });
  }

  return { renderAccountBar, showAuthGate, showPasswordChangeGate };
}
