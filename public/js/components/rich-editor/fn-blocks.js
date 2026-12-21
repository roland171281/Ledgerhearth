'use strict';

/**
 * Rich editor module: blocks
 */

export function installBlocks(__ctx) {
  
  
    /* ---------- Block commands ---------- */
    function clearSlash(block) {
      if (!block) {
        const sel = window.getSelection();
        const node = sel && sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
        if (node && node.nodeType === 3) {
          node.textContent = node.textContent.replace(/^\/\S*/, '');
          __ctx.placeCaret(__ctx.ed, true);
        }
        return;
      }
      if (block.tagName === 'LI') {
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        const t = walker.nextNode();
        if (t && t.textContent.startsWith('/')) t.textContent = '';
        __ctx.placeCaret(block, true);
      } else {
        block.textContent = '';
        __ctx.placeCaret(block, true);
      }
    }
  
  
  
    function cleanChecklistLi(li) {
      // Remove checkbox marker spans and unwrap single content wrapper.
      if (!li) return;
      for (const cb of [...li.querySelectorAll('span.cb')]) cb.remove();
      // If structure is <span>text</span> only, unwrap it for plain paragraphs.
      const kids = [...li.childNodes].filter((n) => !(n.nodeType === 3 && !n.textContent.trim()));
      if (kids.length === 1 && kids[0].nodeType === 1 && kids[0].tagName === 'SPAN' && !kids[0].attributes.length) {
        const span = kids[0];
        while (span.firstChild) li.insertBefore(span.firstChild, span);
        span.remove();
      }
      if (!li.textContent.trim() && !li.querySelector('img,br,hr')) li.innerHTML = '<br>';
    }
  
  
  
    function replaceListWithParagraphs(list) {
      if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) return;
      const sel = __ctx.captureSelectionOffsets();
      const parent = list.parentNode;
      if (!parent) return;
      const items = [...list.children].filter((n) => n.tagName === 'LI');
      const out = [];
      for (const li of items) {
        const p = document.createElement('p');
        p.innerHTML = li.innerHTML;
        __ctx.cleanChecklistLi(p);
        if (!p.textContent.trim() && !p.querySelector('img,br,hr')) p.innerHTML = '<br>';
        parent.insertBefore(p, list);
        out.push(p);
      }
      if (!out.length) {
        const p = document.createElement('p');
        p.innerHTML = '<br>';
        parent.insertBefore(p, list);
        out.push(p);
      }
      list.remove();
      __ctx.setSelectionOffsets(sel);
      if (!window.getSelection()?.rangeCount) __ctx.placeCaret(out[out.length - 1], false);
      return out;
    }
  
  
  
    function convertListType(list, tagName, checklist) {
      if (!list) return;
      const sel = __ctx.captureSelectionOffsets();
      const newList = document.createElement(tagName);
      if (checklist) newList.className = 'checklist';
      while (list.firstChild) newList.appendChild(list.firstChild);
      if (!checklist) {
        newList.classList.remove('checklist');
        // remove checkbox spans when leaving checklist mode
        for (const cb of [...newList.querySelectorAll('span.cb')]) cb.remove();
        // unwrap leftover single wrapper spans from checklist structure
        for (const li of [...newList.querySelectorAll('li')]) __ctx.cleanChecklistLi(li);
      } else {
        // ensure checklist items have checkbox marker
        for (const li of [...newList.children].filter((n) => n.tagName === 'LI')) {
          if (!li.querySelector(':scope > span.cb')) {
            const cb = document.createElement('span');
            cb.className = 'cb';
            cb.setAttribute('contenteditable', 'false');
            li.insertBefore(cb, li.firstChild);
          }
        }
      }
      list.replaceWith(newList);
      __ctx.setSelectionOffsets(sel);
    }
  
  
  
    function makeChecklist(block) {
      if (!block) return;
      const liCtx = block.tagName === 'LI' ? block : (block.closest ? block.closest('li') : null);
      const listCtx = liCtx ? liCtx.parentElement : null;
      const inChecklist = !!(listCtx && listCtx.tagName === 'UL' && listCtx.classList.contains('checklist'));
      if (inChecklist) return; // toggle handled by applyBlock
      if (liCtx && listCtx && (listCtx.tagName === 'UL' || listCtx.tagName === 'OL')) {
        __ctx.convertListType(listCtx, 'ul', true);
        return;
      }
      if (block.closest && block.closest('ul.checklist')) return;
      const ul = document.createElement('ul');
      ul.className = 'checklist';
      const li = document.createElement('li');
      li.innerHTML = block.textContent.trim() ? block.innerHTML : '<br>';
      ul.appendChild(li);
      block.replaceWith(ul);
      __ctx.placeCaret(li, false);
    }
  
  
  
    function makeHr(block) {
      let top = block;
      while (top && top.parentElement && top.parentElement !== __ctx.ed) top = top.parentElement;
      const hr = document.createElement('hr');
      const p = document.createElement('p');
      p.innerHTML = '<br>';
  
      // Resolve a direct-child anchor from current selection if needed.
      if (!top || top.parentElement !== __ctx.ed) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount && __ctx.ed.contains(sel.anchorNode)) {
          let node = sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
          while (node && node.parentElement && node.parentElement !== __ctx.ed) node = node.parentElement;
          if (node && node.parentElement === __ctx.ed) top = node;
        }
      }
  
      if (!top || top.parentElement !== __ctx.ed) {
        // No block wrapper (bare text in editor): insert HR at caret position.
        const sel = window.getSelection();
        if (sel && sel.rangeCount && __ctx.ed.contains(sel.anchorNode)) {
          const r = sel.getRangeAt(0).cloneRange();
          const after = r.cloneRange();
          after.selectNodeContents(__ctx.ed);
          after.setStart(r.endContainer, r.endOffset);
          const afterFrag = after.extractContents();
          p.innerHTML = '';
          p.appendChild(afterFrag);
          if (!p.textContent.trim() && !p.querySelector('img,br,hr')) p.innerHTML = '<br>';
          r.collapse(true);
          r.insertNode(p);
          r.insertNode(hr);
          __ctx.placeCaret(p, true);
          return;
        }
        __ctx.ed.append(hr, p);
        __ctx.placeCaret(p, true);
        return;
      }
  
      const isEmpty = !top.textContent.trim() &&
        !top.querySelector('img, hr, ul, ol, pre, blockquote, p, h1, h2, h3, h4, h5, h6') &&
        !(top.tagName === 'UL' || top.tagName === 'OL');
      if (isEmpty) {
        top.replaceWith(hr, p);
        __ctx.placeCaret(p, true);
        return;
      }
  
      // If cursor is inside this block, split at caret: keep text before in current
      // block, put HR at cursor position, move text after into a new paragraph.
      const sel = window.getSelection();
      const range = (sel && sel.rangeCount && __ctx.ed.contains(sel.anchorNode)) ? sel.getRangeAt(0) : null;
      const canSplit = range && top.contains(range.startContainer)
        && !['UL','OL','PRE','BLOCKQUOTE'].includes(top.tagName);
      if (canSplit) {
        const before = range.cloneRange();
        before.selectNodeContents(top);
        before.setEnd(range.startContainer, range.startOffset);
        const after = range.cloneRange();
        after.selectNodeContents(top);
        after.setStart(range.endContainer, range.endOffset);
  
        const isAtStart = before.toString().length === 0;
        const afterFragProbe = after.cloneContents();
        const isAtEnd = after.toString().length === 0 && !afterFragProbe.querySelector('img,br,hr');
        if (isAtStart) {
          top.parentNode.insertBefore(hr, top);
          __ctx.placeCaret(top, true);
          return;
        }
        if (!isAtEnd) {
          const afterFrag = after.extractContents();
          p.innerHTML = '';
          p.appendChild(afterFrag);
          if (!p.textContent.trim() && !p.querySelector('img,br,hr')) p.innerHTML = '<br>';
          top.parentNode.insertBefore(hr, top.nextSibling);
          top.parentNode.insertBefore(p, hr.nextSibling);
          __ctx.placeCaret(p, true);
          return;
        }
        // caret at end: insert hr after block, new paragraph after hr
        top.parentNode.insertBefore(hr, top.nextSibling);
        top.parentNode.insertBefore(p, hr.nextSibling);
        __ctx.placeCaret(p, true);
        return;
      }
  
      // Default/fallback (e.g. lists/quote/code): insert after the block.
      top.parentNode.insertBefore(hr, top.nextSibling);
      top.parentNode.insertBefore(p, hr.nextSibling);
      __ctx.placeCaret(p, true);
    }

  return { clearSlash, cleanChecklistLi, replaceListWithParagraphs, convertListType, makeChecklist, makeHr };
}
