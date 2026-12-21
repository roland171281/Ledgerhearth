'use strict';

/**
 * Rich editor module: math-bar
 */

export function installMathBar(__ctx) {
  
  
    function openMathBar(el, { isNew = false } = {}) {
      if (!el || !el.isConnected) return;
      __ctx.closeMathPop(false, el);
      __ctx.closeAltPop();
      __ctx.closeLinkPop(false);
      __ctx.closeMenu();
      const initialDisplay = el.getAttribute('data-math') === 'block';
      let display = initialDisplay;
      const originalTex = el.getAttribute('data-tex') || '';
      const pop = document.createElement('div');
      pop.className = 'link-pop math-pop';
      pop.dataset.testid = 'math-pop';
      pop.innerHTML = `
        <div class="math-pop-head">
          <button type="button" class="math-toggle" data-math-toggle title="${__ctx.tr('Zwischen Inline und Block wechseln')}">${initialDisplay ? __ctx.tr('Block') : __ctx.tr('Inline')}</button>
          <button type="button" class="ok" data-math-apply>${__ctx.tr('Übernehmen')}</button>
          <button type="button" class="cancel" data-math-cancel aria-label="${__ctx.tr('Abbrechen')}">×</button>
        </div>
        <textarea class="math-input" rows="2" spellcheck="false" placeholder="${__ctx.tr('LaTeX-Formel')}" aria-label="${__ctx.tr('Formel')}"></textarea>
        <div class="math-preview" data-math-preview aria-live="polite"></div>
        <div class="math-error-msg" data-math-error role="alert" hidden></div>
      `;
      __ctx.wrap.appendChild(pop);
      __ctx.mathPopTarget = el;
      __ctx.ensurePositioned();
      const wr = __ctx.wrap.getBoundingClientRect();
      const ir = el.getBoundingClientRect();
      const pw = Math.min(460, Math.max(260, wr.width - 16));
      pop.style.width = pw + 'px';
      let left = ir.left - wr.left;
      if (left + pw > wr.width - 8) left = wr.width - pw - 8;
      if (left < 8) left = 8;
      pop.style.left = left + 'px';
      const ph = pop.offsetHeight || 160;
      let top = ir.bottom - wr.top + 8;
      if (top + ph > wr.height - 8) top = ir.top - wr.top - ph - 8;
      pop.style.top = Math.max(8, top) + 'px';
  
      const input = pop.querySelector('.math-input');
      const preview = pop.querySelector('[data-math-preview]');
      const errorEl = pop.querySelector('[data-math-error]');
      const toggleBtn = pop.querySelector('[data-math-toggle]');
      const ac = new AbortController();
      __ctx.mathPopAbort = ac;
      input.value = originalTex;
  
      const autosize = () => {
        input.style.height = 'auto';
        input.style.height = Math.min(180, Math.max(38, input.scrollHeight || 38)) + 'px';
      };
      const renderPreview = () => {
        const tex = input.value.trim();
        errorEl.hidden = true;
        errorEl.textContent = '';
        preview.classList.remove('math-preview-error');
        if (!tex) {
          preview.textContent = '';
          preview.classList.remove('math-error');
          return;
        }
        const paint = (katex) => {
          if (!pop.isConnected) return;
          try {
            katex.render(tex, preview, __ctx.katexOptions(display));
            preview.classList.remove('math-preview-error');
            preview.classList.remove('math-error');
            errorEl.hidden = true;
            errorEl.textContent = '';
          } catch (err) {
            preview.textContent = tex;
            preview.classList.add('math-preview-error');
            errorEl.hidden = false;
            errorEl.textContent = __ctx.tr('Ungültige Formel') + ': ' + String((err && err.message) || '');
          }
        };
        if (window.katex && typeof window.katex.render === 'function') paint(window.katex);
        else { preview.textContent = tex; __ctx.loadKatex().then(paint).catch(() => {}); }
      };
  
      const finish = (restoreFocus) => {
        if (pop.isConnected) pop.remove();
        try { ac.abort(); } catch {}
        if (__ctx.mathPopAbort === ac) { __ctx.mathPopAbort = null; __ctx.mathPopTarget = null; }
        if (restoreFocus) { try { __ctx.ed.focus({ preventScroll: true }); } catch { __ctx.ed.focus(); } }
      };
      const cancel = (restoreFocus = true) => {
        finish(restoreFocus);
        if (isNew && el.isConnected) {
          el.remove();
          if (!__ctx.ed.querySelector('p, h1, h2, h3, div, ul, ol, pre, blockquote, hr, img, [data-math]')) {
            __ctx.ed.innerHTML = __ctx.EMPTY_HTML;
            __ctx.placeCaretAtEnd(__ctx.ed);
          }
          __ctx.setHtml(__ctx.currentHtml());
          __ctx.updateBlockLabel();
        }
      };
      const apply = () => {
        const tex = input.value.replace(/\r\n?/g, '\n').trim();
        finish(true);
        if (!el.isConnected) return;
        const target = __ctx.applyMathValue(el, display, tex, { isNew });
        if (target) __ctx.caretAfterNode(target);
      };
  
      pop.addEventListener('mousedown', (e) => { if (e.target !== input) e.preventDefault(); });
      input.addEventListener('input', () => { autosize(); renderPreview(); });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(true); }
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); apply(); }
        else if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !display) { e.preventDefault(); apply(); }
      });
      toggleBtn.addEventListener('click', () => {
        display = !display;
        toggleBtn.textContent = display ? __ctx.tr('Block') : __ctx.tr('Inline');
        renderPreview();
      });
      pop.querySelector('[data-math-apply]').addEventListener('click', apply);
      pop.querySelector('[data-math-cancel]').addEventListener('click', () => cancel(true));
      const onDocDown = (e) => {
        if (!pop.isConnected) return;
        if (pop.contains(e.target) || el.contains(e.target)) return;
        cancel(false);
      };
      document.addEventListener('mousedown', onDocDown, { capture: true, signal: ac.signal });
  
      autosize();
      renderPreview();
      input.focus({ preventScroll: true });
      if (originalTex) input.select();
    }

  return { openMathBar };
}
