'use strict';

/**
 * Rich editor module: code-bar
 */

export function installCodeBar(__ctx) {
  
    function hideCodeLangMenu() {
      if (!__ctx.codeLangMenuEl) return;
      __ctx.codeLangMenuEl.hidden = true;
      const btn = __ctx.codeBarEl && __ctx.codeBarEl.querySelector('.code-lang-btn');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  
  
    function hideCodeBar() {
      __ctx.codeContext = null;
      __ctx.hideCodeLangMenu();
      if (__ctx.codeBarEl) __ctx.codeBarEl.hidden = true;
    }
  
  
    function selectedCodeBlock() {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return null;
      const range = sel.getRangeAt(0);
      if (!__ctx.selValid(range)) return null;
      let node = range.startContainer;
      if (node.nodeType === 3) node = node.parentElement;
      const pre = node && node.closest ? node.closest('pre') : null;
      return pre && __ctx.ed.contains(pre) ? pre : null;
    }
  
  
    function positionCodeLangMenu() {
      if (!__ctx.codeLangMenuEl || __ctx.codeLangMenuEl.hidden || !__ctx.codeBarEl) return;
      const btn = __ctx.codeBarEl.querySelector('.code-lang-btn');
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const mw = __ctx.codeLangMenuEl.offsetWidth || 200;
      const mh = __ctx.codeLangMenuEl.offsetHeight || 240;
      const left = Math.max(8, Math.min(r.left, vw - mw - 8));
      let top = r.bottom + 4;
      if (top + mh > vh - 8) top = r.top - mh - 4;
      top = Math.max(8, Math.min(top, Math.max(8, vh - mh - 8)));
      __ctx.codeLangMenuEl.style.left = left + 'px';
      __ctx.codeLangMenuEl.style.top = top + 'px';
    }
  
  
    function renderCodeLangMenu(pre) {
      if (!__ctx.codeLangMenuEl) return;
      const current = __ctx.codeLanguageOf(pre);
      const values = __ctx.CODE_LANGUAGE_VALUES.slice();
      if (current && !values.includes(current)) values.splice(1, 0, current);
      __ctx.codeLangMenuEl.innerHTML = values.map((value) => {
        const active = value === current;
        return `<button type="button" class="code-lang-opt${active ? ' active' : ''}" role="menuitemradio" aria-checked="${active}" data-code-lang="${__ctx.escAttr(value)}"><span>${__ctx.escAttr(__ctx.codeLanguageLabel(value))}</span><span class="code-lang-check" aria-hidden="true">✓</span></button>`;
      }).join('');
    }
  
  
    function openCodeLangMenu() {
      if (!__ctx.codeContext || !__ctx.codeContext.pre || !__ctx.codeLangMenuEl) return;
      __ctx.renderCodeLangMenu(__ctx.codeContext.pre);
      __ctx.codeLangMenuEl.hidden = false;
      const btn = __ctx.codeBarEl && __ctx.codeBarEl.querySelector('.code-lang-btn');
      if (btn) btn.setAttribute('aria-expanded', 'true');
      __ctx.positionCodeLangMenu();
    }
  
  
    function positionCodeBar() {
      if (!__ctx.codeContext || !__ctx.codeContext.pre || !__ctx.codeContext.pre.isConnected || !__ctx.codeBarEl) {
        __ctx.hideCodeBar();
        return;
      }
      __ctx.ensurePositioned();
      const rect = __ctx.codeContext.pre.getBoundingClientRect();
      const wr = __ctx.wrap.getBoundingClientRect();
      const bw = __ctx.codeBarEl.offsetWidth || 190;
      const bh = __ctx.codeBarEl.offsetHeight || 34;
      let left = rect.right - wr.left - bw;
      if (left < 8) left = Math.max(8, rect.left - wr.left);
      if (left + bw > wr.width - 8) left = Math.max(8, wr.width - bw - 8);
      const er = __ctx.ed.getBoundingClientRect();
      const minTop = Math.max(8, er.top - wr.top + 8);
      const maxTop = Math.max(minTop, Math.min(er.bottom, window.innerHeight) - wr.top - bh - 8);
      let top = rect.top - wr.top - bh - 6;
      if (top < minTop) top = rect.bottom - wr.top + 6;
      top = Math.max(minTop, Math.min(top, maxTop));
      __ctx.codeBarEl.style.left = Math.max(8, left) + 'px';
      __ctx.codeBarEl.style.top = top + 'px';
      __ctx.positionCodeLangMenu();
    }
  
  
    function updateCodeBar() {
      __ctx.highlightCodeBlocks(__ctx.ed);
      if (__ctx.readOnly || !__ctx.codeBarEl) { __ctx.hideCodeBar(); return; }
      const pre = __ctx.selectedCodeBlock();
      if (!pre) { __ctx.hideCodeBar(); return; }
      const same = !!(__ctx.codeContext && __ctx.codeContext.pre === pre);
      __ctx.codeContext = { pre };
      const mermaid = pre.classList.contains('mermaid-source-open') ||
        pre.classList.contains('mermaid-source-collapsed') ||
        /(^|\s)language-mermaid(\s|$)/.test(pre.querySelector('code')?.className || '');
      const exitButton = __ctx.codeBarEl.querySelector('.code-exit-btn');
      if (exitButton) exitButton.hidden = mermaid;
      if (!same) __ctx.hideCodeLangMenu();
      const valueEl = __ctx.codeBarEl.querySelector('.code-lang-value');
      if (valueEl) valueEl.textContent = __ctx.codeLanguageLabel(__ctx.codeLanguageOf(pre));
      __ctx.codeBarEl.hidden = false;
      __ctx.positionCodeBar();
    }
  
  
    function chooseCodeLanguage(value) {
      if (__ctx.readOnly || !__ctx.codeContext || !__ctx.codeContext.pre || !__ctx.codeContext.pre.isConnected) return;
      const pre = __ctx.codeContext.pre;
      __ctx.ensureHistoryBase();
      __ctx.hideImgHandle();
      __ctx.closeMenu();
      __ctx.dismissPaste();
      __ctx.hideCodeLangMenu();
      __ctx.setCodeBlockLanguage(pre, value);
      __ctx.renderMermaidBlocks?.(__ctx.ed);
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBlockLabel();
      __ctx.updateCodeBar();
      __ctx.ed.focus();
      __ctx.restoreSel(true);
    }

  return { hideCodeLangMenu, hideCodeBar, selectedCodeBlock, positionCodeLangMenu, renderCodeLangMenu, openCodeLangMenu, positionCodeBar, updateCodeBar, chooseCodeLanguage };
}
