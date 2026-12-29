'use strict';

/** Installs the account bar renderer. */
export function installAccountBar(__ctx) {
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



  return { renderAccountBar };
}
