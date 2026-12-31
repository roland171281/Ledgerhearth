'use strict';

/**
 * Rich editor module: apply-block
 */

export function installApplyBlock(__ctx) {
  
  
    function applyParagraphCommand(id) {
      const alignCommand = id.startsWith('align-');
      const image = alignCommand && __ctx.imgCur && __ctx.ed.contains(__ctx.imgCur) ? __ctx.imgCur : null;
      if (image) {
        const align = id.slice(6);
        __ctx.ensureHistoryBase();
        image.setAttribute('data-align', align);
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
        __ctx.repositionImgHandleSoon();
        __ctx.updateTableBar();
        return;
      }
      __ctx.ed.focus();
      __ctx.restoreSel();
      const selection = window.getSelection();
      if (!selection || !selection.rangeCount || !__ctx.selValid(selection.getRangeAt(0))) return;
      const range = selection.getRangeAt(0);
      const cells = alignCommand ? __ctx.selectedTableCells() : [];
      const candidates = cells.length ? [] : [...__ctx.ed.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, td, th')]
        .filter((el) => {
          try { return range.intersectsNode(el); } catch { return false; }
        });
      const blocks = candidates.filter((el) => !candidates.some((other) => other !== el && el.contains(other)));
      const targets = cells.length ? cells : blocks;
      if (!targets.length) return;
      __ctx.ensureHistoryBase();
      for (const target of targets) {
        if (alignCommand) {
          const align = id.slice(6);
          if (align === 'left') target.removeAttribute('data-align');
          else target.setAttribute('data-align', align);
        } else {
          const level = Math.max(0, Math.min(8, Number(target.dataset.indent || 0) + (id === 'indent-more' ? 1 : -1)));
          if (level) target.dataset.indent = String(level); else target.removeAttribute('data-indent');
        }
      }
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateTableBar();
    }


    function applyBlock(id, anchorRect) {
      if (__ctx.readOnly) return;
      if (id.startsWith('align-') || id === 'indent-more' || id === 'indent-less') {
        applyParagraphCommand(id);
        return;
      }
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
      if (id === 'link' || id === 'link-internal') {
        __ctx.openLinkForSelection(id === 'link-internal' ? 'internal' : 'external', anchorRect);
        return;
      }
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
          } else if (id === 'code') {
            const pre = document.createElement('pre');
            const code = document.createElement('code');
            code.innerHTML = '<br>';
            pre.appendChild(code);
            __ctx.ed.appendChild(pre);
            __ctx.placeCaret(code, true);
          } else {
            const tag = id === 'quote' ? 'blockquote' : id;
            const el = document.createElement(tag); el.innerHTML = '<br>'; __ctx.ed.appendChild(el); __ctx.placeCaret(el, true);
          }
          __ctx.setHtml(__ctx.currentHtml());
          __ctx.updateBlockLabel();
          __ctx.updateCodeBar();
          return;
        }
      }
  
      if (id === 'p' || id === 'h1' || id === 'h2' || id === 'h3' || id === 'quote' || id === 'code') {
        // Leaving a code block must not keep an inline <code> wrapper inside
        // the new paragraph/heading/quote.
        if (id !== 'code' && block) {
          const pre = block.tagName === 'PRE' ? block : (block.closest ? block.closest('pre') : null);
          if (pre) {
            const preCode = [...pre.children].find((el) => el.tagName === 'CODE');
            if (preCode) __ctx.unwrapElement(preCode);
          }
        }
        const tag = id === 'quote' ? 'blockquote' : id === 'code' ? 'pre' : id;
        // Bare text directly inside the contenteditable root (Chrome does this
        // when the editor starts empty) is wrapped by formatBlock itself.
        const targetTag = block && (id === 'h1' || id === 'h2' || id === 'h3') && block.tagName === tag.toUpperCase() ? 'p' : tag;
        document.execCommand('formatBlock', false, targetTag);
        if (id === 'code') {
          const sel = window.getSelection();
          let node = sel && sel.rangeCount ? sel.anchorNode : null;
          if (node && node.nodeType === 3) node = node.parentElement;
          const pre = node && node.closest ? node.closest('pre') : null;
          if (pre && __ctx.ed.contains(pre)) __ctx.ensureCodeElement(pre);
        }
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

  return { applyParagraphCommand, applyBlock };
}
