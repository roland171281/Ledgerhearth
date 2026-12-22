'use strict';

/**
 * Rich editor module: links
 */

import { INTERNAL_LINK_DEFS } from './internal-links.js';

/** Installs editor actions for links and image alternative text. */
export function installLinks(__ctx) {
  
  
    /* ---------- Link / image / screenshot actions ---------- */
    function closeLinkPop(restore = false) {
      if (__ctx.linkDialogCleanup) {
        const cleanup = __ctx.linkDialogCleanup;
        __ctx.linkDialogCleanup = null;
        cleanup();
      }
      const old = __ctx.wrap.querySelector('.link-pop');
      if (old) old.remove();
      if (restore) { try { __ctx.ed.focus({ preventScroll: true }); } catch { __ctx.ed.focus(); } __ctx.restoreSel(true); }
    }
  
  
    function selectedText() {
      const s = window.getSelection();
      if (!s || !s.rangeCount || s.isCollapsed || !__ctx.selValid(s.getRangeAt(0))) return '';
      return String(s.toString() || '').trim();
    }
  
  
    function looksLikeUrl(text) {
      if (!text || /\s/.test(text)) return false;
      if (/^https?:\/\//i.test(text)) return true;
      return /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+([\/:?#].*)?$/i.test(text);
    }
  
  
    function normalizeUrl(url) {
      url = String(url || '').trim();
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      return url;
    }
  
  
    function openLinkForSelection(mode, anchorRect) {
      __ctx.saveSel();
      const s = window.getSelection();
      let node = s && s.rangeCount ? s.anchorNode : null;
      if (node && node.nodeType === 3) node = node.parentElement;
      const a = node && node.closest ? node.closest('a') : null;
      const prefill = a && __ctx.ed.contains(a) ? (a.getAttribute('href') || '') : '';
      __ctx.openLinkBar(prefill, mode, anchorRect);
    }
  
  
    function applyLinkUrl(url) {
      url = __ctx.normalizeUrl(url);
      __ctx.ensureHistoryBase();
      try { __ctx.ed.focus({ preventScroll: true }); } catch { __ctx.ed.focus(); }
      __ctx.restoreSel(true);
      const s = window.getSelection();
      const selEl = s && s.rangeCount ? (s.anchorNode.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode) : null;
      const existingA = selEl && selEl.closest ? selEl.closest('a') : null;
      if (existingA && __ctx.ed.contains(existingA)) {
        for (const { dataAttr } of Object.values(INTERNAL_LINK_DEFS)) existingA.removeAttribute(dataAttr);
        existingA.setAttribute('href', url);
        existingA.setAttribute('target', '_blank');
        existingA.setAttribute('rel', 'noopener');
      } else if (s && !s.isCollapsed && __ctx.selValid(s.getRangeAt(0))) {
        document.execCommand('createLink', false, url); // Markierung wird verlinkt
      } else {
        document.execCommand('insertHTML', false, `<a href="${__ctx.escAttr(url)}" target="_blank" rel="noopener">${__ctx.escAttr(url)}</a>`);
      }
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBubble();
      __ctx.updateBlockLabel();
    }
  
  
    function closeAltPop() {
      const old = __ctx.wrap.querySelector('.alt-pop');
      if (old) old.remove();
    }
  
  
    function openAltBar(img) {
      __ctx.closeAltPop();
      __ctx.closeMathPop();
      __ctx.closeLinkPop(false);
      const pop = document.createElement('div');
      pop.className = 'link-pop alt-pop';
      pop.innerHTML = `<input type="text" placeholder="${__ctx.tr('Alt-Text')}" aria-label="${__ctx.tr('Alt-Text')}"><button type="button" class="ok">${__ctx.tr('Übernehmen')}</button><button type="button" class="cancel" aria-label="${__ctx.tr('Abbrechen')}">×</button>`;
      __ctx.wrap.appendChild(pop);
      __ctx.ensurePositioned();
      const wr = __ctx.wrap.getBoundingClientRect();
      const ir = img.getBoundingClientRect();
      const pw = Math.min(360, wr.width - 16);
      pop.style.width = pw + 'px';
      let left = ir.left - wr.left;
      if (left + pw > wr.width - 8) left = wr.width - pw - 8;
      if (left < 8) left = 8;
      let top = ir.bottom - wr.top + 8;
      if (top + 48 > wr.height - 8) top = ir.top - wr.top - 48;
      pop.style.left = left + 'px';
      pop.style.top = Math.max(8, top) + 'px';
      const input = pop.querySelector('input');
      input.value = img.getAttribute('alt') || '';
      pop.addEventListener('mousedown', (e) => { if (e.target !== input) e.preventDefault(); });
      input.focus({ preventScroll: true });
      input.select();
      const close = (focusEditor = false) => {
        if (pop.isConnected) pop.remove();
        document.removeEventListener('mousedown', onDocDown, true);
        if (focusEditor) { try { __ctx.ed.focus({ preventScroll: true }); } catch { __ctx.ed.focus(); } }
      };
      const apply = () => {
        const val = input.value.trim();
        __ctx.ensureHistoryBase();
        if (val) img.setAttribute('alt', val); else img.removeAttribute('alt');
        close(true);
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
        if (img.isConnected) __ctx.selectImg(img);
      };
      const onDocDown = (e) => {
        if (!pop.isConnected) { document.removeEventListener('mousedown', onDocDown, true); return; }
        if (pop.contains(e.target)) return;
        close();
      };
      pop.querySelector('.ok').onclick = apply;
      pop.querySelector('.cancel').onclick = () => close(true);
      input.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); apply(); }
        if (e.key === 'Escape') { e.preventDefault(); close(true); }
      };
      document.addEventListener('mousedown', onDocDown, true);
    }
  
  
    function openLinkBar(prefill = '', mode, anchorRect) {
      if (__ctx.openLinkDialog) {
        __ctx.openLinkDialog({ prefill, mode, anchorRect });
        return;
      }
      __ctx.closeAltPop();
      __ctx.closeMathPop();
      __ctx.closeLinkPop(false);
      const pop = document.createElement('div');
      pop.className = 'link-pop';
      pop.innerHTML = `<input type="text" placeholder="${__ctx.tr('URL (https://…)')}" aria-label="${__ctx.tr('Link-URL')}"><button type="button" class="ok">${__ctx.tr('Einfügen')}</button><button type="button" class="cancel" aria-label="${__ctx.tr('Abbrechen')}">×</button>`;
      __ctx.wrap.appendChild(pop);
      __ctx.ensurePositioned();
  
      // Position near saved selection (fallback: near bubble / top of editor).
      let rect = null;
      if (__ctx.selValid(__ctx.savedRange)) {
        rect = __ctx.savedRange.getBoundingClientRect();
      }
      if ((!rect || (rect.width === 0 && rect.height === 0 && rect.top === 0)) && !__ctx.bubbleEl.hidden) {
        rect = __ctx.bubbleEl.getBoundingClientRect();
      }
      const wr = __ctx.wrap.getBoundingClientRect();
      pop.style.left = '8px';
      pop.style.top = '8px';
      if (rect) {
        const pw = Math.min(360, wr.width - 16);
        pop.style.width = pw + 'px';
        let left = rect.left - wr.left;
        let top = rect.bottom - wr.top + 8;
        if (left + pw > wr.width - 8) left = wr.width - pw - 8;
        if (left < 8) left = 8;
        if (top + 44 > wr.height - 8) top = rect.top - wr.top - 44;
        pop.style.left = left + 'px';
        pop.style.top = Math.max(8, top) + 'px';
      } else {
        pop.style.left = '8px';
        pop.style.top = '8px';
      }
  
      const input = pop.querySelector('input');
      if (prefill) input.value = prefill;
      // Keep selection stable while interacting with popover.
      pop.addEventListener('mousedown', (e) => { if (e.target !== input) e.preventDefault(); });
      input.focus({ preventScroll: true });
      if (prefill) input.select();
  
      const close = (restore = false) => {
        if (!pop.isConnected) return;
        pop.remove();
        document.removeEventListener('mousedown', onDocDown, true);
        if (restore) { try { __ctx.ed.focus({ preventScroll: true }); } catch { __ctx.ed.focus(); } __ctx.restoreSel(true); }
      };
      const apply = () => {
        let url = input.value.trim();
        if (!url) { close(true); return; }
        close(false);
        __ctx.applyLinkUrl(url);
      };
      const onDocDown = (e) => {
        if (!pop.isConnected) { document.removeEventListener('mousedown', onDocDown, true); return; }
        if (pop.contains(e.target)) return;
        close(true);
      };
      pop.querySelector('.ok').onclick = apply;
      pop.querySelector('.cancel').onclick = () => { close(true); };
      input.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); apply(); }
        if (e.key === 'Escape') { e.preventDefault(); close(true); }
      };
      document.addEventListener('mousedown', onDocDown, true);
    }

  return { closeLinkPop, selectedText, looksLikeUrl, normalizeUrl, openLinkForSelection, applyLinkUrl, closeAltPop, openAltBar, openLinkBar };
}
