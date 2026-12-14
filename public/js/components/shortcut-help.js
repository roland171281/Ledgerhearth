'use strict';

import { tr } from '../core/format.js';

/** Accessible keyboard-shortcut overview. */
export function createShortcutHelp() {
  const root = document.createElement('div');
  root.id = 'shortcut-help';
  root.className = 'help-backdrop';
  root.hidden = true;
  root.innerHTML = `
    <div class="help-card" role="dialog" aria-modal="true" aria-labelledby="shortcut-help-title">
      <div class="help-head">
        <h2 id="shortcut-help-title">${tr('Tastenkürzel')}</h2>
        <button type="button" class="help-close" aria-label="${tr('Schließen')}" title="${tr('Schließen')}">✕</button>
      </div>
      <div class="help-body" id="shortcut-help-body"></div>
    </div>`;
  document.body.appendChild(root);
  const body = root.querySelector('#shortcut-help-body');
  const closeBtn = root.querySelector('.help-close');
  let previousFocus = null;

  const isOpen = () => !root.hidden;

  function render(groups) {
    body.innerHTML = '';
    for (const group of groups || []) {
      const section = document.createElement('section');
      section.className = 'help-group';
      const title = document.createElement('h3');
      title.textContent = group.title;
      section.appendChild(title);
      for (const item of group.items || []) {
        const row = document.createElement('div');
        row.className = 'help-row';
        const keys = document.createElement('kbd');
        keys.textContent = item.keys;
        const label = document.createElement('span');
        label.textContent = item.label;
        row.append(keys, label);
        section.appendChild(row);
      }
      body.appendChild(section);
    }
  }

  function close() {
    if (!isOpen()) return;
    root.hidden = true;
    if (root.contains(document.activeElement)) document.activeElement.blur();
    const focus = previousFocus;
    previousFocus = null;
    if (focus && focus !== document.body && focus.isConnected && typeof focus.focus === 'function') focus.focus();
  }

  function open(groups) {
    previousFocus = document.activeElement;
    render(groups);
    root.hidden = false;
    requestAnimationFrame(() => closeBtn.focus());
  }

  closeBtn.onclick = close;
  root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
  root.addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      closeBtn.focus();
    }
  });

  return { open, close, isOpen };
}
