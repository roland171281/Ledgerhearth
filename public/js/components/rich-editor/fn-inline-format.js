'use strict';

/**
 * Install semantic inline formatting helpers.
 * @param {object} __ctx Shared rich-editor context.
 * @returns {{toggleInlineMark: (tagName: string) => void}}
 */
export function installInlineFormat(__ctx) {
  function changeInlineMark(tagName, attrs, mode) {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    if (!__ctx.selValid(range) || !__ctx.ed.contains(range.endContainer)) return false;
    const groups = new Map();
    const walker = document.createTreeWalker(__ctx.ed, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent || !range.intersectsNode(node)) continue;
      const start = node === range.startContainer ? range.startOffset : 0;
      const end = node === range.endContainer ? range.endOffset : node.length;
      if (start >= end) continue;
      const block = node.parentElement.closest(__ctx.BLOCK_SELECTOR) || __ctx.ed;
      if (!groups.has(block)) groups.set(block, []);
      groups.get(block).push({ node, start, end });
    }
    const parts = [...groups.entries()];
    if (!parts.length) return false;
    const remove = mode === 'remove' || (mode === 'toggle' && parts.flatMap(([, group]) => group).every(({ node }) => !!node.parentElement.closest(tagName)));
    let first = null;
    let last = null;
    for (const [block, group] of parts.reverse()) {
      const start = group[0];
      const end = group[group.length - 1];
      const startMarker = document.createComment('inline-format-start');
      const endMarker = document.createComment('inline-format-end');
      const startRange = document.createRange();
      const endRange = document.createRange();
      startRange.setStart(start.node, start.start);
      startRange.collapse(true);
      endRange.setStart(end.node, end.end);
      endRange.collapse(true);
      endRange.insertNode(endMarker);
      startRange.insertNode(startMarker);
      __ctx.splitInlineAtMarker(startMarker, block);
      __ctx.splitInlineAtMarker(endMarker, block);
      if (startMarker.parentNode !== endMarker.parentNode) {
        startMarker.remove();
        endMarker.remove();
        continue;
      }
      const selected = document.createRange();
      selected.setStartAfter(startMarker);
      selected.setEndBefore(endMarker);
      const fragment = selected.extractContents();
      const unwrapTags = remove ? [tagName] : [tagName, ...(tagName === 'sup' ? ['sub'] : tagName === 'sub' ? ['sup'] : [])];
      for (const tag of unwrapTags) {
        for (const wrapper of [...fragment.querySelectorAll(tag)]) wrapper.replaceWith(...wrapper.childNodes);
      }
      if (!remove) {
        const wrapper = document.createElement(tagName);
        for (const [name, value] of Object.entries(attrs)) wrapper.setAttribute(name, value);
        wrapper.append(fragment);
        endMarker.parentNode.insertBefore(wrapper, endMarker);
        first = wrapper;
        if (!last) last = wrapper;
      } else {
        const firstNode = fragment.firstChild;
        const lastNode = fragment.lastChild;
        endMarker.parentNode.insertBefore(fragment, endMarker);
        first = firstNode;
        if (!last) last = lastNode;
      }
      startMarker.remove();
      endMarker.remove();
      __ctx.cleanupEmptyInline(block);
    }
    const restored = document.createRange();
    if (first && last) {
      restored.setStartBefore(first);
      restored.setEndAfter(last);
      selection.removeAllRanges();
      selection.addRange(restored);
    }
    return true;
  }

  function toggleInlineMark(tagName, attrs = {}) {
    return changeInlineMark(tagName, attrs, 'toggle');
  }

  function setInlineMark(tagName, attrs = {}) {
    return changeInlineMark(tagName, attrs, 'set');
  }

  function removeInlineMark(tagName) {
    return changeInlineMark(tagName, {}, 'remove');
  }

  return { toggleInlineMark, setInlineMark, removeInlineMark };
}
