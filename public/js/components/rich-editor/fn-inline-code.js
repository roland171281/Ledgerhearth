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
  
  
    const INLINE_BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, blockquote, pre, li, div, td, th';
  
  
    function leafBlocksInRange(range) {
      return [...__ctx.ed.querySelectorAll(INLINE_BLOCK_SELECTOR)].filter((el) =>
        el !== __ctx.ed && range.intersectsNode(el) && !el.querySelector(INLINE_BLOCK_SELECTOR));
    }
  
  
    function subRangeForBlock(range, block) {
      const sub = document.createRange();
      sub.selectNodeContents(block);
      if (block.contains(range.startContainer)) sub.setStart(range.startContainer, range.startOffset);
      if (block.contains(range.endContainer)) sub.setEnd(range.endContainer, range.endOffset);
      return sub.collapsed ? null : sub;
    }
  
  
    function singleWrappedCode(block, range) {
      const selected = range.toString();
      if (!selected) return null;
      return [...block.querySelectorAll('code')]
        .find((code) => range.intersectsNode(code) && code.textContent === selected) || null;
    }
  
  
    function wrapRangeInCode(range) {
      const frag = range.extractContents();
      __ctx.clearInlineFormattingWithin(frag, 'code');
      const code = document.createElement('code');
      code.appendChild(frag);
      range.insertNode(code);
      return code;
    }
  
  
    // Range.extractContents() would put block elements inside <code> when the
    // selection spans paragraphs. Apply inline code separately per leaf block.
    function toggleInlineCodeAcrossBlocks(range) {
      const blocks = leafBlocksInRange(range);
      if (blocks.length < 2) return false;
      const wrapped = [];
      for (const block of blocks) {
        if (block.tagName === 'PRE') continue;
        const sub = subRangeForBlock(range, block);
        if (!sub || !sub.toString()) continue;
        const existing = singleWrappedCode(block, sub);
        if (existing) {
          __ctx.unwrapElement(existing);
          continue;
        }
        wrapped.push(wrapRangeInCode(sub));
      }
      if (wrapped.length) {
        const nr = document.createRange();
        nr.setStart(wrapped[0], 0);
        const last = wrapped[wrapped.length - 1];
        nr.setEnd(last, last.childNodes.length);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(nr);
        }
      }
      return true;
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
  
      if (toggleInlineCodeAcrossBlocks(range)) return;
  
      // Remove any code tags fully inside the selection, then wrap in one <code>.
      const code = wrapRangeInCode(range);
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
