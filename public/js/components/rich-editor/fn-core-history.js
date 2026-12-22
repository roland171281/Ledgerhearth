'use strict';

/**
 * Rich editor module: core-history
 */

export function installCoreHistory(__ctx) {
  
  
    function insertHtmlAtPoint(html, x, y) {
      let range = null;
      if (document.caretRangeFromPoint) {
        range = document.caretRangeFromPoint(x, y);
      } else if (document.caretPositionFromPoint) {
        const pos = document.caretPositionFromPoint(x, y);
        if (pos) {
          range = document.createRange();
          range.setStart(pos.offsetNode, pos.offset);
          range.collapse(true);
        }
      }
      if (!range || !__ctx.ed.contains(range.startContainer)) {
        __ctx.ed.focus();
        range = document.createRange();
        range.selectNodeContents(__ctx.ed);
        range.collapse(false);
      }
      const frag = range.createContextualFragment(html);
      const last = frag.lastChild;
      range.insertNode(frag);
      if (last) {
        const after = document.createRange();
        after.setStartAfter(last);
        after.collapse(true);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(after);
      }
      return last;
    }
  
  
  
    function placeCaretAtEnd(el) {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(r);
    }
  
  
  
    function captureSelectionOffsets(root = __ctx.ed) {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !__ctx.selValid(sel.getRangeAt(0))) return null;
      const r = sel.getRangeAt(0);
      if (!root.contains(r.startContainer) || !root.contains(r.endContainer)) return null;
      return {
        start: __ctx.domOffsetAtPoint(root, r.startContainer, r.startOffset),
        end: __ctx.domOffsetAtPoint(root, r.endContainer, r.endOffset),
      };
    }
  
  
    function setSelectionOffsets(sel, root = __ctx.ed) {
      if (!sel) { __ctx.placeCaretAtEnd(root); return; }
      const startPt = __ctx.domPointAtOffset(root, sel.start, false);
      const endPt = __ctx.domPointAtOffset(root, sel.end, true);
      let range = null;
      if (startPt && endPt) {
        try {
          range = document.createRange();
          range.setStart(startPt.node, startPt.offset);
          range.setEnd(endPt.node, endPt.offset);
        } catch { range = null; }
      }
      if (!range) {
        const placeholder = root.querySelector(':scope > p');
        range = document.createRange();
        if (placeholder && !root.textContent.trim()) {
          range.selectNodeContents(placeholder);
          range.collapse(false);
        } else {
          range.selectNodeContents(root);
          range.collapse(false);
        }
      }
      const s = window.getSelection();
      if (s) { s.removeAllRanges(); s.addRange(range); }
      __ctx.savedRange = range.cloneRange();
    }
  
  
    function captureSnapshot() {
      return { html: __ctx.canonicalHtml(), sel: __ctx.captureSelectionOffsets() };
    }
  
  
    function pushHistorySnapshot(snap = __ctx.captureSnapshot()) {
      if (__ctx.applyingHistory) return;
      const cur = __ctx.historyStack[__ctx.historyIndex];
      if (cur && cur.html === snap.html) return;
      __ctx.historyStack = __ctx.historyStack.slice(0, __ctx.historyIndex + 1);
      __ctx.historyStack.push(snap);
      if (__ctx.historyStack.length > 100) __ctx.historyStack.shift();
      __ctx.historyIndex = __ctx.historyStack.length - 1;
    }
  
  
    function resetHistory() {
      if (__ctx.historyTimer) { clearTimeout(__ctx.historyTimer); __ctx.historyTimer = null; }
      __ctx.historyStack = [__ctx.captureSnapshot()];
      __ctx.historyIndex = 0;
    }
  
  
    function scheduleHistory() {
      if (__ctx.applyingHistory) return;
      if (__ctx.historyTimer) clearTimeout(__ctx.historyTimer);
      __ctx.historyTimer = setTimeout(() => {
        __ctx.historyTimer = null;
        __ctx.pushHistorySnapshot();
      }, 500);
    }
  
  
    function flushHistory() {
      if (__ctx.historyTimer) {
        clearTimeout(__ctx.historyTimer);
        __ctx.historyTimer = null;
        __ctx.pushHistorySnapshot();
      }
    }
  
  
    function ensureHistoryBase() { __ctx.flushHistory(); }
  
  
    function commitHistory() {
      if (__ctx.historyTimer) { clearTimeout(__ctx.historyTimer); __ctx.historyTimer = null; }
      __ctx.pushHistorySnapshot();
    }
  
  
    function applyHistory(index) {
      if (index < 0 || index >= __ctx.historyStack.length) return;
      if (__ctx.historyTimer) { clearTimeout(__ctx.historyTimer); __ctx.historyTimer = null; }
      const snap = __ctx.historyStack[index];
      __ctx.historyIndex = index;
      __ctx.applyingHistory = true;
      try {
        __ctx.hideImgHandle();
        __ctx.closeMenu();
        __ctx.closeLinkPop();
        __ctx.closeAltPop();
        __ctx.closeMathPop();
        __ctx.dismissPaste();
        __ctx.hideTableBar();
        __ctx.hideCodeBar();
        __ctx.bubbleEl.hidden = true;
        __ctx.ed.innerHTML = snap.html;
        __ctx.hydrateMath(__ctx.ed);
        __ctx.applyWidthFallback();
        __ctx.renderMermaidBlocks(__ctx.ed);
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.setSelectionOffsets(snap.sel);
      } finally {
        __ctx.applyingHistory = false;
      }
      __ctx.updateBubble();
      __ctx.updateBlockLabel();
      __ctx.updateTableBar();
      __ctx.updateCodeBar();
    }
  
  
    function undo() {
      __ctx.flushHistory();
      if (__ctx.historyIndex > 0) __ctx.applyHistory(__ctx.historyIndex - 1);
    }
  
  
    function redo() {
      __ctx.flushHistory();
      if (__ctx.historyIndex < __ctx.historyStack.length - 1) __ctx.applyHistory(__ctx.historyIndex + 1);
    }
  
  
    function clearTableResize() { __ctx.tableResize = null; __ctx.wrap.classList.remove('table-resizing'); }
  
  
    function hitResizeHandle(e) {
      const cell = e.target.closest ? e.target.closest('td,th') : null;
      if (!cell || !__ctx.ed.contains(cell)) return null;
      const rect = cell.getBoundingClientRect();
      const x = e.clientX, y = e.clientY;
      const edge = 5;
      const nearRight = Math.abs(x - rect.right) <= edge && y >= rect.top && y <= rect.bottom;
      const nearBottom = Math.abs(y - rect.bottom) <= edge && x >= rect.left && x <= rect.right;
      if (!nearRight && !nearBottom) return null;
      const table = cell.closest('table');
      if (!table) return null;
      const row = cell.parentElement;
      const colIndex = __ctx.directRowCells(row).indexOf(cell);
      if (nearRight && colIndex >= 0) {
        return { type:'col', table, colIndex, startX:x, startW: rect.width };
      }
      if (nearBottom) {
        return { type:'row', row, startY:y, startH: rect.height };
      }
      return null;
    }

  return { insertHtmlAtPoint, placeCaretAtEnd, captureSelectionOffsets, setSelectionOffsets, captureSnapshot, pushHistorySnapshot, resetHistory, scheduleHistory, flushHistory, ensureHistoryBase, commitHistory, applyHistory, undo, redo, clearTableResize, hitResizeHandle };
}
