'use strict';

/**
 * Small accessible listbox for the task-dialog field pills.
 *
 * The trigger and menu are already present in the markup; this module only
 * wires value updates, keyboard navigation, outside clicks and selection.
 */
export function createFieldSelect({
  root, field, trigger, menu, valueEl, options, label,
  getValue, onSelect, isDisabled = () => false,
}) {
  const optionId = (value) => `${menu.id}-opt-${value}`;
  const getOptions = () => (typeof options === 'function' ? options() : options);
  let open = false;

  function renderOptions() {
    const current = getValue();
    menu.innerHTML = '';
    for (const opt of getOptions()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'field-option';
      btn.id = optionId(opt.value);
      btn.dataset.value = opt.value;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(opt.value === current));
      const check = document.createElement('span');
      check.className = 'field-check';
      check.textContent = opt.value === current ? '✓' : '';
      const text = document.createElement('span');
      text.className = 'field-option-label';
      text.textContent = opt.label;
      btn.append(check, text);
      btn.onclick = () => {
        onSelect(opt.value);
        close(true);
      };
      menu.appendChild(btn);
    }
  }

  function update() {
    const current = getValue();
    const selected = getOptions().find((opt) => opt.value === current);
    valueEl.textContent = selected ? selected.label : '';
    trigger.disabled = !!isDisabled();
    trigger.setAttribute('aria-label', `${label}: ${selected ? selected.label : ''}`);
    if (trigger.disabled) close(false);
    if (open) renderOptions();
  }

  function openMenu() {
    if (trigger.disabled) return;
    open = true;
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    renderOptions();
    const selected = menu.querySelector('[aria-selected="true"]') || menu.querySelector('.field-option');
    selected?.focus();
  }

  function close(focusTrigger = false) {
    if (!open) return;
    open = false;
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (focusTrigger) trigger.focus();
  }

  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-controls', menu.id);
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', label);

  trigger.onclick = () => {
    if (trigger.disabled) return;
    if (open) close(true);
    else openMenu();
  };

  trigger.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      openMenu();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    }
  };

  menu.onkeydown = (e) => {
    const buttons = [...menu.querySelectorAll('.field-option')];
    const index = buttons.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = e.key === 'ArrowDown'
        ? Math.min(buttons.length - 1, index + 1)
        : Math.max(0, index - 1);
      buttons[next]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      buttons[e.key === 'Home' ? 0 : buttons.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      close(false);
    }
  };

  root.addEventListener('click', (e) => {
    if (!field.contains(e.target)) close(false);
  });

  update();
  return { update, close };
}
