'use strict';

/**
 * Rich editor module: editor initialization statements
 */

export function runInit03(__ctx) {
  
    // Delete the selected image with Delete/Backspace (Esc clears the selection)
    __ctx.ed.addEventListener('keydown', (e) => {
      if (!__ctx.imgCur) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C' || e.key === 'x' || e.key === 'X')) {
        e.preventDefault();
        const img = __ctx.imgCur;
        const cut = e.key === 'x' || e.key === 'X';
        __ctx.clipboardImage = {
          width: img.style.width || (img.getAttribute('width') ? img.getAttribute('width') + 'px' : ''),
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
        };
        __ctx.ed.focus();
        const range = document.createRange();
        range.selectNode(img);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        if (cut) __ctx.ensureHistoryBase();
        const ok = document.execCommand(cut ? 'cut' : 'copy');
        if (cut) {
          if (!ok && img.isConnected) img.remove();
          __ctx.hideImgHandle();
          __ctx.setHtml(__ctx.currentHtml());
          __ctx.commitHistory();
        } else if (img.isConnected) {
          // Leave the caret after the copied image so Ctrl+V pastes next to it.
          const after = document.createRange();
          after.setStartAfter(img);
          after.collapse(true);
          sel.removeAllRanges();
          sel.addRange(after);
        }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        __ctx.ensureHistoryBase();
        __ctx.imgCur.remove();
        __ctx.hideImgHandle();
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
      } else if (e.key === 'Escape') {
        __ctx.hideImgHandle();
      } else if (e.key === 'Enter' || e.key.length === 1 ||
                 e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' ||
                 e.key === 'PageUp' || e.key === 'PageDown' || e.key === 'Tab') {
        // Any normal editing key leaves image-selection mode. Without this the
        // frame stayed active and a later Backspace deleted the image instead
        // of the text the user was editing.
        __ctx.hideImgHandle();
      }
    });
  
  
  
    __ctx.savedRange = null;
  
  
    __ctx.selValid = (r) => r && r.startContainer && r.startContainer.isConnected && __ctx.ed.contains(r.startContainer);
  
  
    __ctx.saveSel = () => {
      const s = window.getSelection();
      if (s && s.rangeCount && __ctx.selValid(s.getRangeAt(0))) __ctx.savedRange = s.getRangeAt(0).cloneRange();
    };
  
  
    __ctx.captureScroll = () => {
      const entries = [];
      let n = __ctx.wrap;
      while (n && n instanceof HTMLElement) {
        entries.push({ el: n, top: n.scrollTop, left: n.scrollLeft });
        n = n.parentElement;
      }
      entries.push({ el: document.scrollingElement || document.documentElement, top: (document.scrollingElement || document.documentElement).scrollTop, left: (document.scrollingElement || document.documentElement).scrollLeft, win: true });
      return entries;
    };
  
  
    __ctx.restoreScroll = (entries) => {
      for (const e of entries || []) {
        if (e.win) window.scrollTo(e.left || 0, e.top || 0);
        else { e.el.scrollTop = e.top; e.el.scrollLeft = e.left; }
      }
    };
  
  
    __ctx.restoreSel = (force = false) => {
      const s = window.getSelection();
      if (!s) return;
      const cur = s.rangeCount ? s.getRangeAt(0) : null;
      if (!force && __ctx.selValid(cur)) return; // aktuelle Selektion ist brauchbar, nichts restaurieren
      if (__ctx.selValid(__ctx.savedRange)) {
        const scroll = __ctx.captureScroll();
        s.removeAllRanges();
        s.addRange(__ctx.savedRange);
        __ctx.restoreScroll(scroll);
        requestAnimationFrame(() => __ctx.restoreScroll(scroll));
      }
    };
  
  
  
    /* ---------- Undo/redo history ---------- */
    __ctx.historyStack = [];
  
  
    __ctx.historyIndex = -1;
  
  
    __ctx.historyTimer = null;
  
  
    __ctx.applyingHistory = false;
  
  
    __ctx.resetHistory();
  
  
  
    // ---- Table resize (col width / row height) ----
    __ctx.tableResize = null;
  
  
    __ctx.ed.addEventListener('mousemove', (e) => {
      if (__ctx.tableResize) {
        if (__ctx.tableResize.type === 'col') {
          const dx = e.clientX - __ctx.tableResize.startX;
          __ctx.setColWidth(__ctx.tableResize.table, __ctx.tableResize.colIndex, __ctx.tableResize.startW + dx, __ctx.tableResize.startWidths);
        } else if (__ctx.tableResize.type === 'row') {
          const dy = e.clientY - __ctx.tableResize.startY;
          __ctx.setRowHeight(__ctx.tableResize.row, __ctx.tableResize.startH + dy);
        }
        return;
      }
      const hit = __ctx.hitResizeHandle(e);
      if (hit && hit.type === 'col') __ctx.ed.style.cursor = 'col-resize';
      else if (hit && hit.type === 'row') __ctx.ed.style.cursor = 'row-resize';
      else if (__ctx.ed.style.cursor === 'col-resize' || __ctx.ed.style.cursor === 'row-resize') __ctx.ed.style.cursor = '';
    });
  
  
    __ctx.ed.addEventListener('mousedown', (e) => {
      if (__ctx.readOnly) return;
      const hit = __ctx.hitResizeHandle(e);
      if (!hit) return;
      e.preventDefault();
      e.stopPropagation();
      __ctx.ensureHistoryBase();
      if (hit.type === 'col') {
        hit.startWidths = __ctx.snapshotColWidths(hit.table);
        hit.startW = hit.startWidths[hit.colIndex] || hit.startW;
      }
      __ctx.tableResize = hit;
      __ctx.wrap.classList.add('table-resizing');
    });
  
  
    window.addEventListener('mousemove', (e) => {
      if (!__ctx.tableResize) return;
      if (__ctx.tableResize.type === 'col') {
        const dx = e.clientX - __ctx.tableResize.startX;
        __ctx.setColWidth(__ctx.tableResize.table, __ctx.tableResize.colIndex, __ctx.tableResize.startW + dx, __ctx.tableResize.startWidths);
      } else if (__ctx.tableResize.type === 'row') {
        const dy = e.clientY - __ctx.tableResize.startY;
        __ctx.setRowHeight(__ctx.tableResize.row, __ctx.tableResize.startH + dy);
      }
    });
  
  
    window.addEventListener('mouseup', () => {
      if (!__ctx.tableResize) return;
      __ctx.clearTableResize();
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateTableBar();
    });
  
  
  
    __ctx.ed.oninput = () => { __ctx.setHtml(__ctx.currentHtml()); };
  
  
    __ctx.ed.onkeyup = __ctx.saveSel;
  
  
    __ctx.ed.onmouseup = __ctx.saveSel;
  
  
  
    // Checklist: clicking an item toggles it
    __ctx.ed.addEventListener('click', (e) => {
      const li = e.target.closest('li');
      if (li && li.parentElement.classList.contains('checklist')) {
        __ctx.ensureHistoryBase();
        li.classList.toggle('checked');
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
      }
    });
  
  
  
    /* ---------- Rich-text commands, menus, bubble and paste bar ---------- */
    __ctx.SAMPLE_HTML = '<b>Kreta</b> – <i>Highlight</i>: <span style="background-color:#fde68a;color:#166534;font-family:Georgia;font-size:17px">Elafonisi-Strand</span> mit <a href="https://example.com" target="_blank" rel="noopener">Link</a> und <code>Bus 90</code>.';
  
}
