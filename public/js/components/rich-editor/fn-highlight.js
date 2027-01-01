'use strict';

/** Colored marker palette and selection handling for the rich editor. */
const HUE_LABELS = {
  gray: 'Grau', red: 'Rot', orange: 'Orange', yellow: 'Gelb', green: 'Grün',
  teal: 'Türkis', blue: 'Blau', indigo: 'Indigo', purple: 'Violett', pink: 'Pink',
};

/**
 * Installs selection-based text highlighting in the rich editor.
 * @param {object} __ctx Editor context with DOM, selection, history and formatting helpers.
 * @returns {{highlightPaletteHtml: function(): string, initHighlight: function(): void}}
 */
export function installHighlight(__ctx) {
  function highlightPaletteHtml() {
    const swatches = __ctx.TABLE_BG_HUES.map((hue) => __ctx.TABLE_BG_TONES.map((tone) => {
      const color = `${hue}-${tone}`;
      const label = `${__ctx.tr(HUE_LABELS[hue])} ${tone}`;
      return `<button type="button" class="text-color-swatch" data-highlight-choice="${color}" aria-label="${label}" title="${label}"><span data-text-color="${color}" data-text-highlight="${color}"></span></button>`;
    }).join('')).join('');
    return `<button type="button" class="text-color-clear" data-highlight-choice="" aria-label="${__ctx.tr('Keine Hervorhebung')}">${__ctx.tr('Keine Hervorhebung')}</button><div class="text-color-grid">${swatches}</div>`;
  }

  function selectedRange() {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    return __ctx.selValid(range) && __ctx.ed.contains(range.endContainer) ? range : null;
  }

  function sameSelection(expected) {
    const current = selectedRange();
    if (!expected || !current) return false;
    return expected.startContainer === current.startContainer
      && expected.startOffset === current.startOffset
      && expected.endContainer === current.endContainer
      && expected.endOffset === current.endOffset;
  }

  function positionMenu(trigger, menu) {
    const rect = trigger.getBoundingClientRect();
    const above = window.innerHeight - rect.bottom < menu.offsetHeight + 8 && rect.top > menu.offsetHeight + 8;
    menu.style.top = above ? 'auto' : 'calc(100% + 5px)';
    menu.style.bottom = above ? 'calc(100% + 5px)' : 'auto';
    const left = rect.left + menu.offsetWidth > window.innerWidth - 8;
    menu.style.left = left ? 'auto' : '0';
    menu.style.right = left ? '0' : 'auto';
  }

  function initHighlight() {
    const trigger = __ctx.wrap.querySelector('[data-highlight-trigger]');
    const menu = __ctx.wrap.querySelector('.highlight-menu');
    if (!trigger || !menu) return;
    let openedSelection = null;
    const close = () => {
      menu.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      trigger.classList.remove('open');
    };
    trigger.addEventListener('mousedown', (event) => event.preventDefault());
    menu.addEventListener('mousedown', (event) => event.preventDefault());
    trigger.addEventListener('click', () => {
      if (__ctx.readOnly) return;
      __ctx.saveSel();
      openedSelection = selectedRange()?.cloneRange() || null;
      for (const button of menu.querySelectorAll('[data-highlight-choice]')) button.disabled = !selectedRange();
      menu.hidden = !menu.hidden;
      trigger.setAttribute('aria-expanded', String(!menu.hidden));
      trigger.classList.toggle('open', !menu.hidden);
      if (!menu.hidden) positionMenu(trigger, menu);
    });
    menu.addEventListener('click', (event) => {
      const button = event.target.closest('[data-highlight-choice]');
      if (!button || button.disabled) return;
      try { __ctx.ed.focus({ preventScroll: true }); } catch { __ctx.ed.focus(); }
      __ctx.restoreSel(true);
      __ctx.ensureHistoryBase();
      const color = button.dataset.highlightChoice || '';
      if (color) __ctx.setInlineMark('mark', { 'data-text-highlight': color });
      else __ctx.removeInlineMark('mark');
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBubble();
      close();
    });
    __ctx.wrap.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || menu.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      trigger.focus();
    }, true);
    document.addEventListener('mousedown', (event) => {
      if (!trigger.contains(event.target) && !menu.contains(event.target)) close();
    }, true);
    document.addEventListener('selectionchange', () => {
      if (!menu.hidden && !sameSelection(openedSelection)) close();
    });
  }

  return { highlightPaletteHtml, initHighlight };
}
