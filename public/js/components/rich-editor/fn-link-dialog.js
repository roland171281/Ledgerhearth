'use strict';

/** Dedicated link insertion dialogs for the shared rich-text editor. */

import { INTERNAL_LINK_DEFS, parseInternalLink } from './internal-links.js';
import { createLinkTargetTree } from './link-target-tree.js';
import { openMenuPopover, positionMenuElement } from './menu-position.js';

function createDialog(tr, internal) {
  const pop = document.createElement('div');
  pop.className = 'link-pop link-dialog';
  pop.setAttribute('popover', 'manual');
  const title = tr(internal ? 'Interner Link' : 'Externer Link');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', title);
  pop.innerHTML = `
    <header class="link-dialog-header">
      <strong>${title}</strong>
      <button type="button" class="cancel" aria-label="${tr('Schließen')}">×</button>
    </header>
    ${internal ? `
      <input type="search" class="link-target-search" placeholder="${tr('Aufgabe, Projekt oder Seite suchen …')}" aria-label="${tr('Linkziel suchen')}">
      <div class="link-target-results"></div>
      <div class="link-target-selected" aria-live="polite"></div>
    ` : `
      <input type="text" class="link-url-input" placeholder="${tr('URL (https://…)')}" aria-label="${tr('Link-URL')}">
    `}
    <div class="link-dialog-actions">
      <button type="button" class="link-remove">${tr('Link entfernen')}</button>
      <span class="spacer"></span>
      <button type="button" class="ok">${tr('Übernehmen')}</button>
    </div>`;
  return pop;
}

function wireKeys(pop, input, results, close, apply) {
  pop.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === 'Enter' && event.target === input) {
      event.preventDefault();
      apply();
    } else if (results && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      const buttons = [...results.querySelectorAll('button')].filter((button) => !button.closest('[hidden]'));
      const index = buttons.indexOf(document.activeElement);
      if (event.target !== input && index < 0) return;
      event.preventDefault();
      const next = index + (event.key === 'ArrowDown' ? 1 : -1);
      if (next < 0 && index === 0) input.focus();
      else buttons[next]?.focus();
    }
  });
}

/** Installs the dedicated internal picker and external URL dialog on the editor. */
export function installLinkDialog(__ctx) {
  function openLinkDialog({ prefill = '', mode, anchorRect } = {}) {
    const { tr } = __ctx;
    const existingAnchor = __ctx.currentAnchor();
    const existingInternal = parseInternalLink(existingAnchor);
    const context = __ctx.linkContext();
    const internal = !!context && (mode ? mode === 'internal' : !!existingInternal);
    const caret = __ctx.savedRange?.getBoundingClientRect?.();
    const anchor = anchorRect || (caret?.height ? caret : __ctx.toolbarEl.getBoundingClientRect());
    __ctx.closeAltPop();
    __ctx.closeMathPop();
    __ctx.closeLinkPop(false);
    const pop = createDialog(tr, internal);
    const input = pop.querySelector('input');
    const results = pop.querySelector('.link-target-results');
    const status = pop.querySelector('.link-target-selected');
    const ok = pop.querySelector('.ok');
    const remove = pop.querySelector('.link-remove');
    const close = (restore) => __ctx.closeLinkPop(restore);
    let selected = existingInternal;
    const tree = internal && createLinkTargetTree({
      results, data: context.data || {}, tr, onSelect: select,
      onApply: (target) => { select(target); apply(); }, onLayout: position,
    });

    function position() {
      if (pop.isConnected) positionMenuElement(pop, anchor, { preferredBelowHeight: 320 });
    }

    function select(target) {
      selected = target;
      tree.select(target);
      status.textContent = target
        ? `${tr(INTERNAL_LINK_DEFS[target.type].label)}: ${target.title || target.id}`
        : tr('Bitte ein Ziel auswählen.');
      ok.disabled = !target;
    }

    function apply() {
      if (internal) {
        if (!selected) return;
        close(false);
        __ctx.applyInternalTarget(selected);
      } else {
        const url = input.value.trim();
        close(!url);
        if (url) __ctx.applyLinkUrl(url);
      }
    }

    if (internal) {
      select(selected);
      tree.render();
      input.oninput = () => tree.render(input.value);
    } else if (!existingInternal) {
      input.value = existingAnchor?.getAttribute('href') || prefill;
    }
    remove.hidden = !existingAnchor;
    remove.onclick = () => { close(false); __ctx.removeLink(existingAnchor); };
    pop.querySelector('.cancel').onclick = () => close(true);
    ok.onclick = apply;
    wireKeys(pop, input, results, close, apply);
    pop.addEventListener('mousedown', (event) => {
      if (!event.target.closest('input') && event.detail > 1) event.preventDefault();
    });

    const onDocDown = (event) => {
      if (pop.isConnected && !pop.contains(event.target)) close(true);
    };
    __ctx.linkDialogCleanup = () => {
      document.removeEventListener('mousedown', onDocDown, true);
      pop.remove();
    };
    __ctx.wrap.appendChild(pop);
    openMenuPopover(pop);
    position();
    document.addEventListener('mousedown', onDocDown, true);
    input.focus({ preventScroll: true });
  }

  return { openLinkDialog };
}
