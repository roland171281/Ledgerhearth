'use strict';

/** Keyboard navigation and block-boundary editing for Mermaid source/previews. */

/** Installs Mermaid-specific keyboard handling on the shared editor context. */
export function installMermaidKeyboard(__ctx) {
  const consume = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  function isMermaidPre(pre) {
    return !!pre && (pre.classList.contains('mermaid-source-open') ||
      pre.classList.contains('mermaid-source-collapsed') ||
      /(^|\s)language-mermaid(\s|$)/.test(pre.querySelector('code')?.className || ''));
  }

  function currentPre() {
    const block = __ctx.currentBlock?.();
    const pre = block && (block.tagName === 'PRE' ? block : block.closest?.('pre'));
    return pre && __ctx.ed.contains(pre) && isMermaidPre(pre) ? pre : null;
  }

  function exitSourceUp(event) {
    if (!['ArrowUp', 'ArrowLeft'].includes(event.key) || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
    const sel = window.getSelection();
    if (!sel?.rangeCount || !sel.isCollapsed) return false;
    const range = sel.getRangeAt(0);
    const pre = currentPre();
    if (!pre?.classList.contains('mermaid-source-open') || !pre.isContentEditable) return false;
    const probe = document.createRange();
    probe.selectNodeContents(pre);
    probe.setEnd(range.startContainer, range.startOffset);
    if (probe.toString().length) return false;
    consume(event);
    const preview = pre.previousElementSibling;
    let target = preview?.previousElementSibling || null;
    if (target && !target.isContentEditable) target = null;
    if (!target) {
      target = document.createElement('p');
      target.dataset.mermaidPad = '1';
      target.innerHTML = '<br>';
      (preview || pre).insertAdjacentElement('beforebegin', target);
    }
    const next = document.createRange();
    next.selectNodeContents(target);
    next.collapse(false);
    sel.removeAllRanges();
    sel.addRange(next);
    __ctx.saveSel?.();
    return true;
  }

  function selectAdjacent(event) {
    if (!event.shiftKey || event.ctrlKey || event.metaKey || event.altKey ||
        !['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) return false;
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    const sel = window.getSelection();
    if (!sel?.rangeCount || !sel.isCollapsed) return false;
    let block = __ctx.currentBlock?.();
    while (block && block.parentElement && block.parentElement !== __ctx.ed) block = block.parentElement;
    if (!block || !__ctx.ed.contains(block)) return false;
    const range = sel.getRangeAt(0);
    const probe = document.createRange();
    if (back) {
      probe.selectNodeContents(block);
      probe.setEnd(range.startContainer, range.startOffset);
    } else {
      probe.setStart(range.startContainer, range.startOffset);
      probe.setEnd(block, block.childNodes.length);
    }
    if (probe.toString().length) return false;
    let sibling = back ? block.previousElementSibling : block.nextElementSibling;
    while (sibling?.dataset?.mermaidPad === '1') {
      sibling = back ? sibling.previousElementSibling : sibling.nextElementSibling;
    }
    if (!sibling?.classList.contains('mermaid-preview')) return false;
    consume(event);
    __ctx.selectMermaidPreview(sibling);
    return true;
  }

  function deleteAdjacent(event) {
    if (__ctx.menuState || event.ctrlKey || event.metaKey || event.altKey ||
        !['Backspace', 'Delete'].includes(event.key)) return false;
    const sel = window.getSelection();
    if (!sel?.rangeCount || !sel.isCollapsed || !__ctx.selValid(sel.getRangeAt(0))) return false;
    const direction = event.key === 'Backspace' ? -1 : 1;
    const range = sel.getRangeAt(0);
    const node = range.startContainer;
    const offset = range.startOffset;
    const block = __ctx.currentBlock?.();
    if (!block || !__ctx.ed.contains(block)) return false;
    const atEdge = node.nodeType === 3
      ? (direction < 0 ? offset === 0 && !node.previousSibling : offset === (node.textContent || '').length && !node.nextSibling)
      : (direction < 0 ? offset === 0 : offset === (node.childNodes?.length || 0));
    if (!atEdge) return false;
    let sibling = direction < 0 ? block.previousElementSibling : block.nextElementSibling;
    if (sibling?.dataset?.mermaidPad === '1') {
      sibling = direction < 0 ? sibling.previousElementSibling : sibling.nextElementSibling;
    }
    if (sibling?.tagName === 'PRE' && isMermaidPre(sibling)) {
      sibling = direction < 0 ? sibling.previousElementSibling : sibling.nextElementSibling;
    }
    if (!sibling?.classList.contains('mermaid-preview')) return false;
    consume(event);
    __ctx.ensureHistoryBase();
    const empty = !(block.textContent || '').replace(/[\u200B\u00A0\s]/g, '') &&
      !block.closest('table') && !block.querySelector('img,hr,[data-math],table,ul,ol,pre,blockquote');
    __ctx.removeMermaidBlock(sibling);
    if (empty && block.isConnected) block.remove();
    __ctx.setHtml(__ctx.currentHtml());
    const fallback = __ctx.ed.querySelector('p,li,h1,h2,h3,h4,h5,h6,pre,blockquote') || __ctx.ed;
    __ctx.placeCaretAtEnd(fallback);
    __ctx.commitHistory();
    return true;
  }

  function insertParagraphAfter(pre) {
    const paragraph = document.createElement('p');
    paragraph.innerHTML = '<br>';
    pre.insertAdjacentElement('afterend', paragraph);
    const range = document.createRange();
    range.setStart(paragraph, 0);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }

  function handlePadEnter(event, block) {
    if (block?.dataset?.mermaidPad !== '1') return false;
    consume(event);
    __ctx.ensureHistoryBase();
    const next = block.nextElementSibling;
    const isEdge = (element) => element && (isMermaidPre(element) || element.classList?.contains('mermaid-preview'));
    block.innerHTML = '<br>';
    block.dataset.mermaidPad = '1';
    const target = document.createElement('p');
    target.innerHTML = '<br>';
    if (isEdge(next)) block.insertAdjacentElement('beforebegin', target);
    else block.insertAdjacentElement('afterend', target);
    const range = document.createRange();
    range.setStart(target, 0);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    __ctx.setHtml(__ctx.currentHtml());
    __ctx.commitHistory();
    __ctx.updateBlockLabel();
    return true;
  }

  function handleSourceEnter(event, pre, allowExit) {
    if (!pre?.isContentEditable) return false;
    consume(event);
    __ctx.ensureHistoryBase();
    const sel = window.getSelection();
    if (allowExit && sel?.rangeCount && sel.isCollapsed) {
      const range = sel.getRangeAt(0);
      const text = (pre.innerText || pre.textContent || '').replace(/\u00a0/g, ' ');
      const before = document.createRange();
      before.selectNodeContents(pre);
      before.setEnd(range.startContainer, range.startOffset);
      if (before.toString().length === text.length && (text === '' || /\n\s*$/.test(text))) {
        const code = pre.querySelector('code') || pre;
        code.textContent = (code.textContent || '').replace(/\n\s*$/, '');
        insertParagraphAfter(pre);
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
        __ctx.updateBlockLabel();
        return true;
      }
    }
    if (allowExit) document.execCommand('insertLineBreak');
    else insertParagraphAfter(pre);
    __ctx.setHtml(__ctx.currentHtml());
    __ctx.commitHistory();
    __ctx.updateBlockLabel();
    return true;
  }

  __ctx.ed.addEventListener('keydown', (event) => {
    if (__ctx.readOnly) return;
    if (exitSourceUp(event) || selectAdjacent(event) || deleteAdjacent(event)) return;
    if (__ctx.menuState || event.key !== 'Enter' || event.shiftKey || event.altKey) return;
    const block = __ctx.currentBlock?.();
    const mod = event.ctrlKey || event.metaKey;
    if (!mod && handlePadEnter(event, block)) return;
    const pre = currentPre();
    if (pre && handleSourceEnter(event, pre, !mod)) return;
  });
}
