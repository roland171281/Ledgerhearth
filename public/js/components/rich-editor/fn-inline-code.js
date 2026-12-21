'use strict';

/**
 * Rich editor module: inline-code
 */

export function installInlineCode(__ctx) {
  
    function closestInline(node, tag) {
      const el = node && node.nodeType === 3 ? node.parentElement : node;
      const found = el && el.closest ? el.closest(tag) : null;
      return found && __ctx.ed.contains(found) ? found : null;
    }
  
  
    function toggleInlineCode() {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      const anchorCode = __ctx.closestInline(sel.anchorNode, 'code');
      const focusCode = __ctx.closestInline(sel.focusNode, 'code');
      const existing = anchorCode && anchorCode === focusCode ? anchorCode : null;
      if (existing) {
        // Unwrap the whole code element but keep the selected text selected.
        const before = document.createRange();
        before.setStart(range.startContainer, range.startOffset);
        before.collapse(true);
        const startMarker = document.createComment('cs');
        const endMarker = document.createComment('ce');
        const rStart = range.cloneRange();
        const rEnd = range.cloneRange();
        rEnd.collapse(false);
        rEnd.insertNode(endMarker);
        rStart.collapse(true);
        rStart.insertNode(startMarker);
        __ctx.unwrapElement(existing);
        const nr = document.createRange();
        nr.setStartAfter(startMarker);
        nr.setEndBefore(endMarker);
        sel.removeAllRanges();
        sel.addRange(nr);
        startMarker.remove();
        endMarker.remove();
        return;
      }
  
      // Remove any code tags fully inside the selection, then wrap in one <code>.
      const frag = range.extractContents();
      __ctx.clearInlineFormattingWithin(frag, 'code');
      const code = document.createElement('code');
      code.appendChild(frag);
      range.insertNode(code);
      const nr = document.createRange();
      nr.selectNodeContents(code);
      sel.removeAllRanges();
      sel.addRange(nr);
    }
  
  
    function clearInlineFormattingWithin(root, selector) {
      if (!root || !root.querySelectorAll) return;
      for (const el of [...root.querySelectorAll(selector)]) {
        if (el.parentNode) __ctx.unwrapElement(el);
      }
    }

  return { closestInline, toggleInlineCode, clearInlineFormattingWithin };
}
