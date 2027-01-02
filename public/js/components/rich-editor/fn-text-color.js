'use strict';

/** Rich editor module: accessible text color selection for marked text. */
const TEXT_COLOR_LABELS = {
  gray: 'Grau', red: 'Rot', orange: 'Orange', yellow: 'Gelb', green: 'Grün',
  teal: 'Türkis', blue: 'Blau', indigo: 'Indigo', purple: 'Violett', pink: 'Pink',
};

/**
 * Installs selection-based text color controls in the rich editor.
 * @param {object} __ctx Editor context with DOM, selection, history and formatting helpers.
 * @returns {{textColorPaletteHtml: function(): string, initTextColor: function(): void}}
 */
export function installTextColor(__ctx) {
  function textColorPaletteHtml() {
    const swatches = __ctx.TABLE_BG_HUES.map((hue) => __ctx.TABLE_BG_TONES.map((tone) => {
      const color = `${hue}-${tone}`;
      const label = `${__ctx.tr(TEXT_COLOR_LABELS[hue])} ${tone}`;
      return `<button type="button" class="text-color-swatch" data-text-color-choice="${color}" aria-label="${label}" title="${label}"><span data-text-color="${color}"></span></button>`;
    }).join('')).join('');
    return `<button type="button" class="text-color-clear" data-text-color-choice="" aria-label="${__ctx.tr('Keine Textfarbe')}">${__ctx.tr('Keine Farbe')}</button><div class="text-color-grid">${swatches}</div>`;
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

  function selectedTextGroups(range) {
    const groups = new Map();
    const walker = document.createTreeWalker(__ctx.ed, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent || !range.intersectsNode(node)) continue;
      const start = node === range.startContainer ? range.startOffset : 0;
      const end = node === range.endContainer ? range.endOffset : node.length;
      if (start >= end) continue;
      const parent = node.parentElement;
      const block = parent.closest(__ctx.BLOCK_SELECTOR) || __ctx.ed;
      if (!groups.has(block)) groups.set(block, []);
      groups.get(block).push({ node, start, end });
    }
    return [...groups.values()];
  }

  function stripColors(root) {
    const elements = [...root.childNodes].flatMap((node) => [
      ...(node.nodeType === 1 ? [node, ...node.querySelectorAll('[data-text-color], [style]')] : []),
    ]);
    for (const element of elements) {
      element.removeAttribute('data-text-color');
      element.style?.removeProperty('color');
      if (element.hasAttribute('style') && !element.style.length) element.removeAttribute('style');
    }
  }

  function selectedNodesRange(first, last) {
    if (!first || !last) return null;
    const range = document.createRange();
    range.setStartBefore(first);
    range.setEndAfter(last);
    return range;
  }

  function replaceSelectedGroup(group, color) {
    const firstPoint = group[0];
    const lastPoint = group[group.length - 1];
    const range = document.createRange();
    range.setStart(firstPoint.node, firstPoint.start);
    range.setEnd(lastPoint.node, lastPoint.end);
    const fragment = range.extractContents();
    stripColors(fragment);
    let ancestor = firstPoint.node.parentElement;
    while (ancestor && ancestor !== __ctx.ed) {
      if (ancestor.hasAttribute('data-text-color') && !ancestor.textContent.trim()) {
        ancestor.removeAttribute('data-text-color');
      }
      ancestor = ancestor.parentElement;
    }
    if (!fragment.firstChild) return null;
    let first = fragment.firstChild;
    let last = fragment.lastChild;
    if (color) {
      const wrapper = document.createElement('span');
      wrapper.dataset.textColor = color;
      wrapper.append(fragment);
      range.insertNode(wrapper);
      first = wrapper;
      last = wrapper;
    } else range.insertNode(fragment);
    return { first, last };
  }

  function positionTextColorMenu(trigger, menu) {
    const rect = trigger.getBoundingClientRect();
    const opensAbove = window.innerHeight - rect.bottom < menu.offsetHeight + 8 && rect.top > menu.offsetHeight + 8;
    menu.style.top = opensAbove ? 'auto' : 'calc(100% + 5px)';
    menu.style.bottom = opensAbove ? 'calc(100% + 5px)' : 'auto';
    const opensLeft = rect.left + menu.offsetWidth > window.innerWidth - 8;
    menu.style.left = opensLeft ? 'auto' : '0';
    menu.style.right = opensLeft ? '0' : 'auto';
  }

  function applyTextColor(color) {
    if (__ctx.readOnly) return;
    try { __ctx.ed.focus({ preventScroll: true }); } catch { __ctx.ed.focus(); }
    __ctx.restoreSel(true);
    const range = selectedRange();
    if (!range) return;
    const groups = selectedTextGroups(range);
    if (!groups.length) return;
    __ctx.ensureHistoryBase();
    let firstAffected = null;
    let lastAffected = null;
    for (const group of groups.reverse()) {
      const affected = replaceSelectedGroup(group, color);
      if (!affected) continue;
      firstAffected = affected.first;
      if (!lastAffected) lastAffected = affected.last;
    }
    const selection = window.getSelection();
    const restored = selectedNodesRange(firstAffected, lastAffected);
    selection.removeAllRanges();
    if (restored) selection.addRange(restored);
    __ctx.setHtml(__ctx.currentHtml());
    __ctx.commitHistory();
    __ctx.updateBubble();
  }

  function initTextColor() {
    const trigger = __ctx.wrap.querySelector('[data-text-color-trigger]');
    const menu = __ctx.wrap.querySelector('.text-color-menu:not(.highlight-menu)');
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
      const range = selectedRange();
      openedSelection = range?.cloneRange() || null;
      for (const button of menu.querySelectorAll('[data-text-color-choice]')) {
        button.disabled = !range;
      }
      menu.hidden = !menu.hidden;
      trigger.setAttribute('aria-expanded', String(!menu.hidden));
      trigger.classList.toggle('open', !menu.hidden);
      if (!menu.hidden) positionTextColorMenu(trigger, menu);
    });
    menu.addEventListener('click', (event) => {
      const button = event.target.closest('[data-text-color-choice]');
      if (!button || button.disabled) return;
      applyTextColor(button.dataset.textColorChoice || '');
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

  return { textColorPaletteHtml, initTextColor };
}
