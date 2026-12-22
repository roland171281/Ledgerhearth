'use strict';

/** Render grouped command or search result buttons in the palette list. */
export function renderPaletteItems(list, rows, selected, execute) {
  list.innerHTML = '';
  let lastGroup = '';
  rows.forEach((command, index) => {
    if (command.group && command.group !== lastGroup) {
      const heading = document.createElement('div');
      heading.className = 'palette-group';
      if (command.category) heading.dataset.category = command.category;
      heading.textContent = command.group;
      list.appendChild(heading);
      lastGroup = command.group;
    }
    list.appendChild(createItem(command, index, selected, execute));
  });
}

/** Updates listbox selection and the combobox active descendant. */
export function updatePaletteSelection(list, input, selected) {
  const items = [...list.querySelectorAll('.palette-item')];
  for (const item of items) {
    const active = Number(item.dataset.index) === selected;
    item.classList.toggle('sel', active);
    item.setAttribute('aria-selected', String(active));
  }
  const active = list.querySelector(`.palette-item[data-index="${selected}"]`);
  if (active) {
    input.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  } else input.removeAttribute('aria-activedescendant');
}

function createItem(command, index, selected, execute) {
  const item = document.createElement('button');
  item.type = 'button';
  item.className = `palette-item${command.description ? ' has-description' : ''}${index === selected ? ' sel' : ''}`;
  item.id = `palette-option-${index}`;
  item.dataset.index = String(index);
  item.setAttribute('role', 'option');
  item.setAttribute('aria-selected', String(index === selected));
  item.append(createItemTop(command));
  if (command.description) item.append(createDescription(command.description));
  if (command.shortcut) item.append(createShortcut(command.shortcut));
  item.onclick = () => execute(index);
  return item;
}

function createItemTop(command) {
  const top = document.createElement('span');
  top.className = 'palette-item-top';
  const label = document.createElement('span');
  label.className = 'palette-label';
  label.textContent = command.label || '';
  const hint = document.createElement('span');
  hint.className = 'palette-hint';
  hint.textContent = command.hint || '';
  top.append(label, hint);
  return top;
}

function createDescription(value) {
  const description = document.createElement('span');
  description.className = 'palette-description';
  description.textContent = value;
  return description;
}

function createShortcut(value) {
  const shortcut = document.createElement('span');
  shortcut.className = 'palette-shortcut';
  shortcut.textContent = value;
  return shortcut;
}
