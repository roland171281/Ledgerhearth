'use strict';

/**
 * Rich editor module: formatting
 */

export function installFormatting(__ctx) {
  
    function currentBlock() {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return null;
      let node = sel.anchorNode;
      if (!node || !__ctx.ed.contains(node)) return null;
      if (node.nodeType === 3) node = node.parentElement;
      if (!node) return null;
      const block = node.closest ? node.closest(__ctx.BLOCK_SELECTOR) : null;
      return block === __ctx.ed ? null : block;
    }
  
  
    function placeCaret(node, atStart = false) {
      __ctx.ed.focus();
      const r = document.createRange();
      r.selectNodeContents(node);
      r.collapse(!!atStart);
      const s = window.getSelection();
      if (!s) return;
      s.removeAllRanges();
      s.addRange(r);
    }
  
  
    function cleanupEmptyHeadings() {
      for (const h of __ctx.ed.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
        if (h.textContent.replace(/[\u200B\uFEFF\u00A0\s]/g, '') || h.querySelector('img')) continue;
        const sel = window.getSelection();
        const ownsCaret = sel && sel.rangeCount && h.contains(sel.anchorNode);
        const paragraph = document.createElement('p');
        paragraph.innerHTML = '<br>';
        h.replaceWith(paragraph);
        if (ownsCaret) __ctx.placeCaret(paragraph, true);
      }
    }

    function prepareHeadingDelete(event) {
      if (!['deleteContentBackward', 'deleteContentForward'].includes(event.inputType)) return;
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || !selection.rangeCount) return;
      const range = selection.getRangeAt(0);
      const node = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
      const heading = node.closest?.('h1, h2, h3, h4, h5, h6');
      if (!heading || !heading.nextElementSibling || range.toString() !== heading.textContent) return;
      const paragraph = document.createElement('p');
      for (const attr of heading.attributes) paragraph.setAttribute(attr.name, attr.value);
      while (heading.firstChild) paragraph.append(heading.firstChild);
      heading.replaceWith(paragraph);
    }
  
  
  
    // Insert a block-level element when the selection is not inside a block
    // (for example after opening a task and clicking the toolbar directly).
    function insertBlockAtSelection(node) {
      const sel = window.getSelection();
      const range = sel && sel.rangeCount && __ctx.selValid(sel.getRangeAt(0))
        ? sel.getRangeAt(0)
        : null;
      if (range && range.startContainer === __ctx.ed) {
        const ref = __ctx.ed.childNodes[range.startOffset] || null;
        __ctx.ed.insertBefore(node, ref);
        return node;
      }
      let top = null;
      if (range) {
        let n = range.startContainer.nodeType === 3
          ? range.startContainer.parentElement
          : range.startContainer;
        while (n && n.parentElement && n.parentElement !== __ctx.ed) n = n.parentElement;
        if (n && n.parentElement === __ctx.ed) top = n;
      }
      if (top) top.parentNode.insertBefore(node, top.nextSibling);
      else __ctx.ed.appendChild(node);
      return node;
    }
  
  
    function insertCallout(kind) {
      const safe = ['info','warning','decision'].includes(kind) ? kind : 'info';
      const block = __ctx.currentBlock();
      // If inside a callout already, just change its kind.
      let node = window.getSelection()?.anchorNode;
      if (node && node.nodeType === 3) node = node.parentElement;
      const existing = node && node.closest ? node.closest('[data-callout]') : null;
      if (existing && __ctx.ed.contains(existing)) {
        existing.setAttribute('data-callout', safe);
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
        __ctx.updateBlockLabel();
        return;
      }
      const div = document.createElement('div');
      div.setAttribute('data-callout', safe);
      const inner = block && !['UL','OL','TABLE','PRE'].includes(block.tagName) ? block : null;
      if (inner && inner !== __ctx.ed) {
        // move block content into callout
        while (inner.firstChild) div.appendChild(inner.firstChild);
        if (!div.textContent.trim() && !div.querySelector('img,[data-math]')) div.innerHTML = '<br>';
        inner.replaceWith(div);
      } else {
        div.innerHTML = '<br>';
        insertBlockAtSelection(div);
      }
      __ctx.placeCaret(div, false);
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBlockLabel();
    }
  
  
  
    /* ---------- Formatierung löschen ---------- */
    function isInlineElement(el) {
      return !!(el && el.nodeType === 1 && el !== __ctx.ed && el.matches && el.matches(__ctx.INLINE_FORMAT_SELECTOR));
    }
  
  
    // Split inline wrappers around a boundary marker so clearing formatting only
    // affects the selected text and leaves formatting on unselected neighbours.
    function splitInlineAtMarker(marker, stopEl) {
      while (marker.parentNode && marker.parentNode !== stopEl) {
        const parent = marker.parentNode;
        if (!__ctx.isInlineElement(parent)) break;
        const grand = parent.parentNode;
        if (!grand) break;
        const right = parent.cloneNode(false);
        let n = marker.nextSibling;
        while (n) {
          const next = n.nextSibling;
          right.appendChild(n);
          n = next;
        }
        parent.removeChild(marker);
        const afterParent = parent.nextSibling;
        grand.insertBefore(marker, afterParent);
        grand.insertBefore(right, marker.nextSibling);
      }
    }
  
  
    function cleanupEmptyInline(root) {
      if (!root || !root.querySelectorAll) return;
      for (const el of [...root.querySelectorAll(__ctx.INLINE_FORMAT_SELECTOR)]) {
        if (!el.textContent && !el.querySelector('img, br')) el.remove();
      }
    }


    function clearBlockFormatting(block) {
      if (!block || block === __ctx.ed) return;
      if (/^H[1-6]$/.test(block.tagName)) {
        const paragraph = document.createElement('p');
        while (block.firstChild) paragraph.appendChild(block.firstChild);
        block.replaceWith(paragraph);
        block = paragraph;
      }
      block.removeAttribute('data-align');
      block.removeAttribute('data-indent');
      block.removeAttribute('align');
      block.removeAttribute('style');
      const cell = block.closest('td, th');
      if (cell && __ctx.ed.contains(cell)) {
        cell.removeAttribute('data-align');
        cell.removeAttribute('align');
      }
    }
  
  
    function clearRangeInBlock(block, range) {
      if (!range || range.collapsed) return null;
      const startMarker = document.createComment('cf');
      const endMarker = document.createComment('cf');
      const rStart = range.cloneRange();
      const rEnd = range.cloneRange();
      // Insert the end marker first: splitting at the later offset keeps the
      // earlier start offset in the original text node valid.
      rEnd.collapse(false);
      rEnd.insertNode(endMarker);
      rStart.collapse(true);
      rStart.insertNode(startMarker);
      __ctx.splitInlineAtMarker(startMarker, block);
      __ctx.splitInlineAtMarker(endMarker, block);
      if (startMarker.parentNode !== endMarker.parentNode) {
        startMarker.remove();
        endMarker.remove();
        return null;
      }
  
      const r = document.createRange();
      r.setStartAfter(startMarker);
      r.setEndBefore(endMarker);
      const frag = r.extractContents();
      __ctx.clearInlineFormatting(frag);
      const nodes = [...frag.childNodes];
      endMarker.parentNode.insertBefore(frag, endMarker);
      const first = nodes.length ? nodes[0] : null;
      const last = nodes.length ? nodes[nodes.length - 1] : null;
      startMarker.remove();
      endMarker.remove();
      __ctx.cleanupEmptyInline(block);
      return first && last && first.isConnected && last.isConnected ? { first, last } : null;
    }
  
  
    function clearFormatting() {
      if (__ctx.readOnly) return;
      __ctx.ed.focus();
      __ctx.restoreSel();
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !__ctx.selValid(sel.getRangeAt(0))) return;
      __ctx.ensureHistoryBase();
  
      if (sel.isCollapsed) {
        const anchor = sel.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
        const block = __ctx.currentBlock() || anchor?.closest?.('td, th');
        if (block) {
          __ctx.clearInlineFormatting(block);
          __ctx.clearBlockFormatting(block);
        }
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
        __ctx.updateBubble();
        __ctx.updateBlockLabel();
        return;
      }
  
      const range = sel.getRangeAt(0).cloneRange();
      const allBlocks = [...__ctx.ed.querySelectorAll(`${__ctx.BLOCK_SELECTOR}, td, th`)];
      const intersecting = allBlocks.filter((el) => range.intersectsNode(el));
      // Only process the innermost blocks; extracting across block boundaries
      // would clone paragraphs into each other and create extra visual lines.
      const blocks = intersecting.filter((el) =>
        !intersecting.some((other) => other !== el && el.contains(other)));
      const targets = blocks.length ? blocks : [__ctx.ed];
  
      const entries = [];
      for (const block of targets) {
        const br = document.createRange();
        br.selectNodeContents(block);
        const sub = document.createRange();
        if (range.compareBoundaryPoints(Range.START_TO_START, br) <= 0) {
          sub.setStart(br.startContainer, br.startOffset);
        } else {
          sub.setStart(range.startContainer, range.startOffset);
        }
        if (range.compareBoundaryPoints(Range.END_TO_END, br) >= 0) {
          sub.setEnd(br.endContainer, br.endOffset);
        } else {
          sub.setEnd(range.endContainer, range.endOffset);
        }
        if (!sub.collapsed) entries.push({ block, sub });
      }
  
      const cleared = [];
      for (const { block, sub } of entries) {
        const res = __ctx.clearRangeInBlock(block, sub);
        if (res) cleared.push(res);
        __ctx.clearBlockFormatting(block);
      }
      if (cleared.length) {
        const first = cleared[0].first;
        const last = cleared[cleared.length - 1].last;
        if (first && last && first.isConnected && last.isConnected) {
          const nr = document.createRange();
          nr.setStartBefore(first);
          nr.setEndAfter(last);
          sel.removeAllRanges();
          sel.addRange(nr);
        }
      }
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBubble();
      __ctx.updateBlockLabel();
    }

  return { currentBlock, placeCaret, cleanupEmptyHeadings, prepareHeadingDelete, insertCallout, isInlineElement, splitInlineAtMarker, cleanupEmptyInline, clearRangeInBlock, clearBlockFormatting, clearFormatting };
}
