'use strict';

/** Keyboard initialization for tables, lists, code and menus. */

/** Runs installEditorKeyboardInteractions. */
export function installEditorKeyboardInteractions(__ctx) {
  
  
    __ctx.ed.addEventListener('keydown', (e) => {
      if (__ctx.readOnly) return;
      if (__ctx.codeLangMenuEl && !__ctx.codeLangMenuEl.hidden && e.key === 'Escape') {
        e.preventDefault();
        __ctx.hideCodeLangMenu();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        if (e.shiftKey) __ctx.redo(); else __ctx.undo();
        return;
      }
      if (mod && !e.altKey && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        __ctx.redo();
        return;
      }
      if (!__ctx.menuState && !mod && !e.altKey && (e.key === 'Backspace' || e.key === 'Delete')) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount && sel.isCollapsed && __ctx.selValid(sel.getRangeAt(0))) {
          const math = __ctx.neighborMathFromCaret(sel.getRangeAt(0), e.key === 'Backspace' ? -1 : 1);
          if (math) {
            e.preventDefault();
            __ctx.hideImgHandle();
            __ctx.removeMathNodeAt(math);
            return;
          }
          // Avoid browser "select whole table" when deleting an empty line next to a table.
          const block = __ctx.currentBlock();
          const blockText = block ? (block.textContent || '').replace(/[\u200B\u00A0\s]/g, '') : '';
          const isEmptyBlock = block && !block.closest('table') && !blockText &&
            !block.querySelector('img, hr, [data-math], table, ul, ol, pre, blockquote');
          if (isEmptyBlock) {
            const next = block.nextElementSibling;
            const prev = block.previousElementSibling;
            if (e.key === 'Delete' && next && next.tagName === 'TABLE') {
              e.preventDefault();
              __ctx.ensureHistoryBase();
              const target = next.querySelector('th, td');
              block.remove();
              if (target) __ctx.placeCaretInCell(target); else __ctx.placeCaretAtEnd(__ctx.ed);
              __ctx.setHtml(__ctx.currentHtml());
              __ctx.commitHistory();
              __ctx.updateTableBar();
              return;
            }
            if (e.key === 'Backspace' && prev && prev.tagName === 'TABLE') {
              e.preventDefault();
              __ctx.ensureHistoryBase();
              const cells = prev.querySelectorAll('td, th');
              const target = cells[cells.length - 1];
              block.remove();
              if (target) __ctx.placeCaretInCell(target); else __ctx.placeCaretAtEnd(__ctx.ed);
              __ctx.setHtml(__ctx.currentHtml());
              __ctx.commitHistory();
              __ctx.updateTableBar();
              return;
            }
          }
          // Also catch non-empty? no. But catch empty block where currentBlock() is the editor-root-ish case is not needed.
          // Handle case: caret at end of block (empty or not) and next is table: browser may select table on Delete.
          if (e.key === 'Delete' && block && !block.closest('table')) {
            const next = block.nextElementSibling;
            if (next && next.tagName === 'TABLE') {
              // If caret is at end of this block, browser would select table. Remove empty block or move caret into table.
              const r = sel.getRangeAt(0);
              const atEnd = (() => { try { const tail=document.createRange(); tail.selectNodeContents(block); tail.setStart(r.endContainer,r.endOffset); return tail.toString().replace(/[\u200B\u00A0\s]/g,'')===''; } catch { return false; } })();
              if (atEnd && isEmptyBlock) {
                e.preventDefault();
                __ctx.ensureHistoryBase();
                const target = next.querySelector('th, td');
                block.remove();
                if (target) __ctx.placeCaretInCell(target);
                __ctx.setHtml(__ctx.currentHtml());
                __ctx.commitHistory();
                __ctx.updateTableBar();
                return;
              }
            }
          }
        }
      }
      if (!__ctx.menuState && !mod && !e.altKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount && sel.isCollapsed && __ctx.selValid(sel.getRangeAt(0))) {
          const dir = e.key === 'ArrowRight' ? 1 : -1;
          const math = __ctx.neighborMathFromCaret(sel.getRangeAt(0), dir);
          if (math) {
            const m = math.closest ? math.closest(__ctx.MATH_SELECTOR) : math;
            if (m && m.getAttribute('data-math') === 'block') {
              e.preventDefault();
              __ctx.hideImgHandle();
              __ctx.caretAcrossBlockMath(m, dir);
              return;
            }
            if (m) {
              e.preventDefault();
              __ctx.hideImgHandle();
              __ctx.setCaretBeforeOrAfter(m, dir > 0);
              return;
            }
          }
        }
      }
      if (mod && e.code === 'Space') {
        e.preventDefault();
        __ctx.clearFormatting();
        return;
      }
      if (mod && !e.altKey && e.shiftKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        __ctx.saveSel();
        __ctx.openLinkForSelection();
        return;
      }
      if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const cell = __ctx.selectedTableCellFromSelection();
        if (cell) {
          e.preventDefault();
          if (__ctx.menuState) __ctx.closeMenu();
          __ctx.moveTableCell(cell, e.shiftKey);
          return;
        }
        const block = __ctx.currentBlock();
        const pre = block && (block.tagName === 'PRE' ? block : (block.closest ? block.closest('pre') : null));
        if (pre && __ctx.ed.contains(pre)) {
          e.preventDefault();
          if (__ctx.menuState) __ctx.closeMenu();
          __ctx.handleCodeTab(pre, e.shiftKey);
          return;
        }
        const li = __ctx.listItemForSelection();
        if (li) {
          e.preventDefault();
          if (__ctx.menuState) __ctx.closeMenu();
          __ctx.handleListIndent(li, e.shiftKey);
          return;
        }
      }
      if (!__ctx.menuState && e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const cell = __ctx.selectedTableCellFromSelection();
        if (cell) {
          e.preventDefault();
          __ctx.ensureHistoryBase();
          __ctx.hideImgHandle();
          const sel = window.getSelection();
          if (sel && sel.rangeCount && __ctx.selValid(sel.getRangeAt(0))) {
            const r = sel.getRangeAt(0);
            r.deleteContents();
            const br = document.createElement('br');
            r.insertNode(br);
            const after = document.createRange();
            after.setStartAfter(br);
            after.collapse(true);
            sel.removeAllRanges();
            sel.addRange(after);
          }
          __ctx.setHtml(__ctx.currentHtml());
          __ctx.commitHistory();
          __ctx.saveSel();
          __ctx.updateTableBar();
          return;
        }
      }
      if (!__ctx.menuState && e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const li = __ctx.listItemForSelection();
        if (li && __ctx.isEmptyListItem(li)) {
          e.preventDefault();
          __ctx.ensureHistoryBase();
          __ctx.exitEmptyListItem(li);
          __ctx.setHtml(__ctx.currentHtml());
          __ctx.commitHistory();
          __ctx.updateBlockLabel();
          return;
        }
      }
      if (!__ctx.menuState && e.key === 'Backspace' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const li = __ctx.listItemForSelection();
        const sel = window.getSelection();
        if (li && sel && sel.rangeCount && sel.isCollapsed) {
          const off = __ctx.captureSelectionOffsets(li);
          if (off && off.start === 0 && off.end === 0) {
            e.preventDefault();
            __ctx.handleListIndent(li, true); // nested -> outdent, top-level -> paragraph
            return;
          }
        }
      }
      if (!__ctx.menuState) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = __ctx.menuState.items.length;
        if (!n) return;
        __ctx.menuState.active = (__ctx.menuState.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
        __ctx.renderMenu();
      } else if (e.key === 'Enter') {
        if (__ctx.menuState.items[__ctx.menuState.active]) {
          e.preventDefault();
          __ctx.executeMenu(__ctx.menuState.items[__ctx.menuState.active]);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        __ctx.closeMenu();
      }
    });
  
}
