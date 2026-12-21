'use strict';

/**
 * Rich editor module: apply-block
 */

export function installApplyBlock(__ctx) {
  
  
    function applyBlock(id) {
      if (__ctx.readOnly) return;
      const inTableCell = !!__ctx.selectedTableCellFromSelection();
      if (id === 'table') {
        __ctx.ed.focus();
        __ctx.restoreSel();
        __ctx.showTablePicker();
        return;
      }
      if (id === 'math' || id === 'mathblock') {
        if (id === 'mathblock' && inTableCell) return;
        __ctx.ed.focus();
        __ctx.restoreSel();
        __ctx.ensureHistoryBase();
        __ctx.insertMathNode(id === 'mathblock');
        return;
      }
      if (id === 'calloutInfo' || id === 'calloutWarn' || id === 'calloutDecision') {
        if (inTableCell) return;
        __ctx.ed.focus();
        __ctx.restoreSel();
        __ctx.ensureHistoryBase();
        __ctx.insertCallout(id === 'calloutWarn' ? 'warning' : id === 'calloutDecision' ? 'decision' : 'info');
        return;
      }
      if (inTableCell && ['p', 'h1', 'h2', 'h3', 'quote', 'code', 'ul', 'ol', 'check', 'hr'].includes(id)) return;
      __ctx.ensureHistoryBase();
      try {
      __ctx.ed.focus();
      __ctx.restoreSel();
      if (id === 'link') { __ctx.saveSel(); __ctx.openLinkForSelection(); return; }
      if (id === 'image') { __ctx.pickImage(); return; }
      if (id === 'screenshot') { __ctx.startScreenshot(); return; }
  
      let block = __ctx.currentBlock();
      const blockCmds = ['p', 'h1', 'h2', 'h3', 'quote', 'code', 'ul', 'ol', 'check', 'hr'];
      if (blockCmds.includes(id)) {
        const empty = !__ctx.ed.textContent.trim() && !__ctx.ed.querySelector('img, hr, ul, ol, pre, blockquote, h1, h2, h3, h4, h5, h6, p');
        if (!block && empty) {
          __ctx.ed.innerHTML = '';
          if (id === 'hr') {
            const hr = document.createElement('hr');
            const p = document.createElement('p'); p.innerHTML = '<br>';
            __ctx.ed.append(hr, p);
            const r = document.createRange(); r.setStart(p, 0); r.collapse(true);
            const s = window.getSelection(); if (s) { s.removeAllRanges(); s.addRange(r); }
          } else if (id === 'check') {
            const ul = document.createElement('ul'); ul.className = 'checklist';
            const li = document.createElement('li'); li.innerHTML = '<br>'; ul.appendChild(li); __ctx.ed.appendChild(ul);
            __ctx.placeCaret(li, false);
          } else if (id === 'ul' || id === 'ol') {
            const list = document.createElement(id === 'ul' ? 'ul' : 'ol');
            const li = document.createElement('li'); li.innerHTML = '<br>'; list.appendChild(li); __ctx.ed.appendChild(list);
            __ctx.placeCaret(li, true);
          } else {
            const tag = id === 'quote' ? 'blockquote' : id === 'code' ? 'pre' : id;
            const el = document.createElement(tag); el.innerHTML = '<br>'; __ctx.ed.appendChild(el); __ctx.placeCaret(el, true);
          }
          __ctx.setHtml(__ctx.currentHtml());
          __ctx.updateBlockLabel();
          __ctx.updateCodeBar();
          return;
        }
      }
  
      if (id === 'p' || id === 'h1' || id === 'h2' || id === 'h3' || id === 'quote' || id === 'code') {
        const tag = id === 'quote' ? 'blockquote' : id === 'code' ? 'pre' : id;
        // Bare text directly inside the contenteditable root (Chrome does this
        // when the editor starts empty) is wrapped by formatBlock itself.
        const targetTag = block && (id === 'h1' || id === 'h2' || id === 'h3') && block.tagName === tag.toUpperCase() ? 'p' : tag;
        document.execCommand('formatBlock', false, targetTag);
        __ctx.cleanupEmptyHeadings();
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.updateBlockLabel();
        __ctx.updateCodeBar();
        return;
      }
  
      // Divider/checklist need a real block element to replace. Bare text gets
      // wrapped into a paragraph first; list commands let Chrome convert the
      // line directly (a p wrapper would make it emit invalid <p><ul>).
      if (!block && (id === 'check' || id === 'hr') &&
          (__ctx.ed.textContent.trim() || __ctx.ed.querySelector('img, hr, ul, ol, pre, blockquote'))) {
        document.execCommand('formatBlock', false, 'p');
        block = __ctx.currentBlock();
      }
      if (!block && (id === 'ul' || id === 'ol')) {
        const offsets = __ctx.captureSelectionOffsets();
        document.execCommand(id === 'ul' ? 'insertUnorderedList' : 'insertOrderedList');
        __ctx.setHtml(__ctx.currentHtml());
        if (offsets) __ctx.setSelectionOffsets(offsets);
        __ctx.updateBlockLabel();
        return;
      }
      if (!block) return;
  
      if (id === 'ul' || id === 'ol') {
        const liCtx = block.tagName === 'LI' ? block : (block.closest ? block.closest('li') : null);
        const listCtx = liCtx ? liCtx.parentElement : null;
        const isUl = listCtx && listCtx.tagName === 'UL' && !listCtx.classList.contains('checklist');
        const isOl = listCtx && listCtx.tagName === 'OL';
        const isChecklist = listCtx && listCtx.tagName === 'UL' && listCtx.classList.contains('checklist');
        if (id === 'ul' && isUl) {
          __ctx.replaceListWithParagraphs(listCtx); // toggle off
        } else if (id === 'ol' && isOl) {
          __ctx.replaceListWithParagraphs(listCtx); // toggle off
        } else if (id === 'ul' && (isOl || isChecklist)) {
          __ctx.convertListType(listCtx, 'ul', false);
        } else if (id === 'ol' && (isUl || isChecklist)) {
          __ctx.convertListType(listCtx, 'ol', false);
        } else {
          const cmd = id === 'ul' ? 'insertUnorderedList' : 'insertOrderedList';
          const offsets = __ctx.captureSelectionOffsets();
          if (block.tagName !== 'LI' && block.tagName !== 'DIV') {
            document.execCommand('formatBlock', false, 'div');
          }
          document.execCommand(cmd);
          if (offsets) __ctx.setSelectionOffsets(offsets);
        }
      } else if (id === 'check') {
        const liCtx = block.tagName === 'LI' ? block : (block.closest ? block.closest('li') : null);
        const listCtx = liCtx ? liCtx.parentElement : null;
        const isChecklist = listCtx && listCtx.tagName === 'UL' && listCtx.classList.contains('checklist');
        if (isChecklist) __ctx.replaceListWithParagraphs(listCtx); // toggle off
        else __ctx.makeChecklist(block);
      } else if (id === 'hr') {
        __ctx.makeHr(block);
      }
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.updateBlockLabel();
      } finally {
        __ctx.commitHistory();
      }
    }

  return { applyBlock };
}
