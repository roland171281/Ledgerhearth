'use strict';

import { tr } from '../core/format.js';

/** Accessible command palette. Commands are supplied by the app on open. */
export function createCommandPalette({ createCommand } = {}) {
  const root = document.createElement('div');
  root.id = 'command-palette';
  root.className = 'palette-backdrop';
  root.hidden = true;
  root.innerHTML = `
    <div class="palette-card" role="dialog" aria-modal="true" aria-label="${tr('Befehlspalette')}">
      <input id="palette-input" type="text" role="combobox" aria-autocomplete="list"
        aria-controls="palette-list" aria-expanded="false" autocomplete="off" spellcheck="false"
        placeholder="${tr('Befehl oder Aufgabe suchen …')}" />
      <div class="palette-list" id="palette-list" role="listbox" aria-label="${tr('Befehle')}"></div>
      <div class="palette-foot">${tr('↑↓ Navigieren · Enter Ausführen · Esc Schließen')}</div>
    </div>`;
  document.body.appendChild(root);

  const input = root.querySelector('#palette-input');
  const list = root.querySelector('#palette-list');
  let commands = [];
  let filtered = [];
  let selected = 0;
  let previousFocus = null;

  const isOpen = () => !root.hidden;

  function updateSelection() {
    const items = [...list.querySelectorAll('.palette-item')];
    for (const item of items) {
      const on = Number(item.dataset.index) === selected;
      item.classList.toggle('sel', on);
      item.setAttribute('aria-selected', String(on));
    }
    const active = list.querySelector(`.palette-item[data-index="${selected}"]`);
    if (active) {
      input.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function render() {
    const rawQuery = input.value.trim();
    const q = rawQuery.toLowerCase();
    filtered = commands.filter((cmd) => {
      const haystack = `${cmd.label || ''} ${cmd.hint || ''} ${cmd.group || ''}`.toLowerCase();
      return !q || haystack.includes(q);
    });
    if (q && typeof createCommand === 'function') {
      const dynamic = createCommand(rawQuery);
      if (dynamic) filtered.push(dynamic);
    }
    filtered = filtered.slice(0, 60);
    selected = Math.max(0, Math.min(selected, filtered.length - 1));
    list.innerHTML = '';
    if (!filtered.length) {
      list.innerHTML = `<div class="palette-empty">${tr('Keine Befehle gefunden.')}</div>`;
      input.removeAttribute('aria-activedescendant');
      return;
    }
    let lastGroup = '';
    filtered.forEach((cmd, index) => {
      if (cmd.group && cmd.group !== lastGroup) {
        const heading = document.createElement('div');
        heading.className = 'palette-group';
        heading.textContent = cmd.group;
        list.appendChild(heading);
        lastGroup = cmd.group;
      }
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'palette-item' + (index === selected ? ' sel' : '');
      item.id = 'palette-option-' + index;
      item.dataset.index = String(index);
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(index === selected));
      const label = document.createElement('span');
      label.className = 'palette-label';
      label.textContent = cmd.label;
      const hint = document.createElement('span');
      hint.className = 'palette-hint';
      hint.textContent = cmd.hint || '';
      const shortcut = document.createElement('span');
      shortcut.className = 'palette-shortcut';
      shortcut.textContent = cmd.shortcut || '';
      item.append(label, hint);
      if (cmd.shortcut) item.append(shortcut);
      item.onclick = () => execute(index);
      list.appendChild(item);
    });
    updateSelection();
  }

  function close() {
    if (!isOpen()) return;
    root.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('palette-open');
    if (root.contains(document.activeElement)) document.activeElement.blur();
    const focus = previousFocus;
    previousFocus = null;
    if (focus && focus !== document.body && focus.isConnected && typeof focus.focus === 'function') focus.focus();
  }

  function execute(index) {
    const cmd = filtered[index];
    if (!cmd) return;
    close();
    Promise.resolve(cmd.run()).catch((err) => console.error('[palette]', err));
  }

  function open(nextCommands) {
    commands = nextCommands || [];
    previousFocus = document.activeElement;
    input.value = '';
    selected = 0;
    root.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    document.body.classList.add('palette-open');
    render();
    input.focus();
  }

  input.oninput = () => { selected = 0; render(); };
  input.onkeydown = (e) => {
    if (!isOpen()) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      selected = Math.max(0, Math.min(filtered.length - 1, selected + dir));
      updateSelection();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      selected = e.key === 'Home' ? 0 : Math.max(0, filtered.length - 1);
      updateSelection();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(selected);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      input.focus();
    }
  };
  root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });

  return { open, close, isOpen };
}
