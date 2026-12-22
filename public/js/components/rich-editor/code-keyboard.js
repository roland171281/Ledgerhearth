'use strict';

/** Enter and Ctrl/Cmd+Enter behavior for ordinary editable code blocks. */

/** Installs non-Mermaid code-block keyboard handling. */
export function installCodeKeyboard(__ctx) {
  function codePre() {
    const block = __ctx.currentBlock?.();
    const pre = block && (block.tagName === 'PRE' ? block : block.closest?.('pre'));
    if (!pre || !__ctx.ed.contains(pre)) return null;
    if (pre.classList.contains('mermaid-source-open') || pre.classList.contains('mermaid-source-collapsed') ||
        /(^|\s)language-mermaid(\s|$)/.test(pre.querySelector('code')?.className || '')) return null;
    return pre;
  }

  function paragraphAfter(pre) {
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

  __ctx.ed.addEventListener('keydown', (event) => {
    if (__ctx.readOnly || __ctx.menuState || event.key !== 'Enter' || event.shiftKey || event.altKey) return;
    const pre = codePre();
    if (!pre) return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod) {
      event.preventDefault();
      event.stopImmediatePropagation();
      __ctx.ensureHistoryBase();
      paragraphAfter(pre);
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBlockLabel();
      return;
    }
    if (!pre.isContentEditable) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    __ctx.ensureHistoryBase();
    const sel = window.getSelection();
    if (sel?.rangeCount && sel.isCollapsed) {
      const range = sel.getRangeAt(0);
      const text = (pre.innerText || pre.textContent || '').replace(/\u00a0/g, ' ');
      const before = document.createRange();
      before.selectNodeContents(pre);
      before.setEnd(range.startContainer, range.startOffset);
      if (before.toString().length === text.length && (text === '' || /\n\s*$/.test(text))) {
        const code = pre.querySelector('code') || pre;
        code.textContent = (code.textContent || '').replace(/\n\s*$/, '');
        paragraphAfter(pre);
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
        __ctx.updateBlockLabel();
        return;
      }
    }
    document.execCommand('insertLineBreak');
    __ctx.setHtml(__ctx.currentHtml());
    __ctx.commitHistory();
  });
}
