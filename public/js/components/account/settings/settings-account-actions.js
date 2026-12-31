'use strict';

/** Installs token, password, locale, server, and logout actions. */
export function installSettingsAccountActions(__ctx, __lc) {
      __lc.loadTokens = async () => {
        const listEl = __lc.bd.querySelector('#tok-list');
        try {
          const { tokens } = await __ctx.api.listTokens();
          if (!tokens.length) { listEl.innerHTML = `<div class="c-empty">${__ctx.tr('Noch keine Tokens vorhanden')}</div>`; return; }
          listEl.innerHTML = '';
          for (const tok of tokens) {
            const row = document.createElement('div');
            row.className = 'tok-row';
            const info = document.createElement('span');
            info.className = 'tok-info';
            info.textContent = `${tok.label || 'Token'} · ${__ctx.fmtTime(tok.createdAt)}${tok.lastUsedAt ? ` · ${__ctx.tr('zuletzt')} ` + __ctx.fmtTime(tok.lastUsedAt) : ''}`;
            const del = document.createElement('button');
            del.className = 'mini-x';
            del.textContent = '✕';
            del.title = __ctx.tr('Token widerrufen');
            del.onclick = async () => { await __ctx.api.deleteToken(tok.id); __lc.loadTokens(); };
            row.append(info, del);
            listEl.appendChild(row);
          }
        } catch (err) {
          listEl.textContent = __ctx.i18n.errorMessage(err);
        }
      };


      __lc.loadTokens();



      __lc.bd.querySelector('#tok-add').onclick = async () => {
        const label = __lc.bd.querySelector('#tok-label').value.trim() || 'MCP';
        const created = await __ctx.api.createToken(label);
        __lc.bd.querySelector('#tok-label').value = '';
        const box = __lc.bd.querySelector('#tok-created');
        box.style.display = '';
        box.innerHTML = '';
        const txt = document.createElement('code');
        txt.textContent = created.token;
        const cp = document.createElement('button');
        cp.textContent = __ctx.tr('Kopieren');
        cp.onclick = () => { navigator.clipboard?.writeText(created.token); cp.textContent = __ctx.tr('Kopiert ✓'); };
        const hint = document.createElement('div');
        hint.className = 'tok-hint';
        hint.textContent = __ctx.tr('Nur jetzt sichtbar — als LEDGERHEARTH_API_TOKEN (oder MYTODOS_API_TOKEN) für mcp-server.js verwenden.');
        box.append(txt, cp, hint);
        __lc.loadTokens();
      };



      __lc.bd.querySelector('#pw-save').onclick = async () => {
        const msg = __lc.bd.querySelector('#pw-msg');
        msg.textContent = '';
        try {
          const res = await __ctx.api.changePassword(__lc.bd.querySelector('#pw-old').value, __lc.bd.querySelector('#pw-new').value);
          if (res && res.user) __ctx.setUser(res.user);
          __lc.bd.querySelector('#pw-old').value = '';
          __lc.bd.querySelector('#pw-new').value = '';
          msg.textContent = __ctx.tr('Passwort geändert ✓');
        } catch (err) {
          msg.textContent = __ctx.i18n.errorMessage(err);
        }
      };



      __lc.bd.querySelector('#acc-locale').onchange = async (e) => {
        const locale = e.target.value;
        __ctx.i18n.setLocale(locale);
        try {
          const res = await __ctx.api.updatePreferences({ locale });
          if (res && res.user) __ctx.setUser(res.user);
        } catch (err) {
          console.error('[prefs]', err);
        }
        __lc.close();
        __ctx.renderAccountBar();
        __ctx.render();
      };



      __lc.bd.querySelector('#acc-server')?.addEventListener('click', () => {
        __lc.close();
        __ctx.api.configureServer?.();
      });



      __lc.bd.querySelector('#acc-logout-all').onclick = async () => {
        __ctx.flushMutations();
        await __ctx.api.logoutAll();
        __ctx.setUser(null);
        __ctx.resetData();
        __ctx.setOverlay(null);
        __lc.close();
        __ctx.renderAccountBar();
        __ctx.render();
        await __ctx.showAuthGate(false);
        await __ctx.loadAllData();
        __ctx.api.connectEvents();
        __ctx.renderAccountBar();
        __ctx.render();
      };



      __lc.bd.querySelector('#acc-logout').onclick = async () => {
        __ctx.flushMutations();
        await __ctx.api.logout();
        __ctx.setUser(null);
        __ctx.resetData();
        __ctx.setOverlay(null);
        __lc.close();
        __ctx.renderAccountBar();
        __ctx.render();
        await __ctx.showAuthGate(false);
        await __ctx.loadAllData();
        __ctx.api.connectEvents();
        __ctx.renderAccountBar();
        __ctx.render();
      };
  }
