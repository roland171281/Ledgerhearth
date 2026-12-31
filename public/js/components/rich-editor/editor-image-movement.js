'use strict';

/**
 * Rich editor image movement lifecycle and handlers
 */

export function installEditorImageMovement(__ctx) {
  
    __ctx.cancelImageMove = () => {
      if (__ctx.moveGhost) { __ctx.moveGhost.remove(); __ctx.moveGhost = null; }
      if (__ctx.moveCandidate?.img) __ctx.moveCandidate.img.style.opacity = '';
      __ctx.moveCandidate = null;
    };
  
  
  
    __ctx.beginImageMove = (e) => {
      if (!__ctx.moveCandidate || __ctx.moveCandidate.started) return;
      if (Math.hypot(e.clientX - __ctx.moveCandidate.startX, e.clientY - __ctx.moveCandidate.startY) < 6) return;
      const img = __ctx.moveCandidate.img;
      const ir = img.getBoundingClientRect();
      __ctx.moveCandidate.started = true;
      __ctx.moveCandidate.html = img.outerHTML;
      __ctx.moveCandidate.offsetX = __ctx.moveCandidate.startX - ir.left;
      __ctx.moveCandidate.offsetY = __ctx.moveCandidate.startY - ir.top;
      __ctx.moveGhost = img.cloneNode(true);
      __ctx.moveGhost.removeAttribute('id');
      __ctx.moveGhost.style.cssText = `position:fixed;left:${ir.left}px;top:${ir.top}px;width:${ir.width}px;height:auto;max-width:none;margin:0;opacity:.72;pointer-events:none;z-index:10000;`;
      document.body.appendChild(__ctx.moveGhost);
      img.style.opacity = '.35';
      __ctx.hideImgHandle();
    };
  
  
  
    __ctx.finishImageMove = (e) => {
      if (!__ctx.moveCandidate) return;
      const candidate = __ctx.moveCandidate;
      __ctx.moveCandidate = null;
      if (__ctx.moveGhost) { __ctx.moveGhost.remove(); __ctx.moveGhost = null; }
      if (!candidate.started) return;
      candidate.img.style.opacity = '';
      const range = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
      if (!range || !__ctx.ed.contains(range.startContainer)) return;
      __ctx.ensureHistoryBase();
      const inserted = __ctx.insertHtmlAtPoint(candidate.html, e.clientX, e.clientY);
      if (candidate.img.isConnected) candidate.img.remove();
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      if (inserted && inserted.nodeType === 1 && inserted.tagName === 'IMG') __ctx.selectImg(inserted);
    };
  
  
  
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => __ctx.positionImgHandle());
      ro.observe(__ctx.ed);
      ro.observe(__ctx.wrap);
    }
  
  
  
    document.addEventListener('mousemove', (e) => {
      if (__ctx.imgDrag) {
        if (!__ctx.imgCur || !__ctx.imgCur.isConnected) return;
        const px = Math.min(__ctx.imgDrag.maxW, Math.max(24, Math.round(__ctx.imgDrag.startW + e.clientX - __ctx.imgDrag.startX)));
        __ctx.imgCur.style.width = px + 'px';
        __ctx.imgCur.setAttribute('width', String(px)); // fallback if a browser drops inline styles while moving
        __ctx.positionImgHandle();
        return;
      }
      if (!__ctx.moveCandidate) return;
      if (!__ctx.moveCandidate.started) __ctx.beginImageMove(e);
      if (!__ctx.moveCandidate.started || !__ctx.moveGhost) return;
      __ctx.moveGhost.style.left = (e.clientX - __ctx.moveCandidate.offsetX) + 'px';
      __ctx.moveGhost.style.top = (e.clientY - __ctx.moveCandidate.offsetY) + 'px';
      const er = __ctx.ed.getBoundingClientRect();
      if (e.clientY > er.bottom - 24) __ctx.ed.scrollTop += 12;
      else if (e.clientY < er.top + 24) __ctx.ed.scrollTop -= 12;
    });
  
  
    document.addEventListener('mouseup', (e) => {
      if (__ctx.imgDrag) {
        __ctx.imgDrag = null;
        document.body.style.cursor = '';
        __ctx.setHtml(__ctx.currentHtml()); // Breite persistent speichern
        __ctx.commitHistory();
        return;
      }
      __ctx.finishImageMove(e);
    });
  
  
    window.addEventListener('blur', __ctx.cancelImageMove);
  
  
    __ctx.wrap.addEventListener('scroll', __ctx.positionImgHandle, true);
  
  
    __ctx.ed.addEventListener('click', (e) => {
      const m = e.target.closest && e.target.closest(__ctx.MATH_SELECTOR);
      if (m && __ctx.ed.contains(m)) {
        e.preventDefault();
        __ctx.hideImgHandle();
        if (__ctx.mathPopTarget === m) {
          const inp = __ctx.wrap.querySelector('.math-pop .math-input');
          if (inp) inp.focus({ preventScroll: true });
        } else {
          __ctx.saveSel();
          __ctx.openMathBar(m);
        }
        return;
      }
      const img = e.target.closest && e.target.closest('img');
      if (img && __ctx.ed.contains(img)) __ctx.selectImg(img); else __ctx.hideImgHandle();
    });
  
  
    __ctx.ed.addEventListener('dblclick', (e) => {
      if (__ctx.readOnly) return;
      const m = e.target.closest && e.target.closest(__ctx.MATH_SELECTOR);
      if (m && __ctx.ed.contains(m)) {
        e.preventDefault();
        __ctx.hideImgHandle();
        if (__ctx.mathPopTarget !== m) { __ctx.saveSel(); __ctx.openMathBar(m); }
        const inp = __ctx.wrap.querySelector('.math-pop .math-input');
        if (inp) { inp.focus({ preventScroll: true }); inp.select(); }
        return;
      }
      const img = e.target.closest && e.target.closest('img');
      if (img && __ctx.ed.contains(img)) {
        e.preventDefault();
        __ctx.hideImgHandle();
        __ctx.openAltBar(img);
      }
    });
  
  
    __ctx.ed.addEventListener('mousedown', (e) => {
      if (__ctx.readOnly || e.button !== 0) return;
      const img = e.target.closest && e.target.closest('img');
      if (!img || !__ctx.ed.contains(img)) return;
      // Disable native image drag entirely. It re-inserts clones (often after a
      // delay and without the width); the pointer-based move below is predictable.
      e.preventDefault();
      __ctx.ed.focus();
      __ctx.selectImg(img);
      const ir = img.getBoundingClientRect();
      __ctx.moveCandidate = {
        img,
        startX: e.clientX,
        startY: e.clientY,
        offsetX: e.clientX - ir.left,
        offsetY: e.clientY - ir.top,
        started: false,
        html: img.outerHTML,
      };
    });
  
  
    // Remove the frame/handle as soon as the selected image disappears from the editor
    // (e.g. Backspace/Delete, content swap via setHtml)
    __ctx.repositionImgHandleSoon = () => {
      if (!__ctx.imgCur) return;
      requestAnimationFrame(() => __ctx.positionImgHandle());
    };
  
  
    __ctx.ed.addEventListener('input', __ctx.repositionImgHandleSoon);
  
  
    __ctx.ed.addEventListener('keyup', __ctx.repositionImgHandleSoon);
  
  
    new MutationObserver(() => {
      if (!__ctx.imgCur) return;
      if (!__ctx.imgCur.isConnected) { __ctx.hideImgHandle(); return; }
      __ctx.positionImgHandle();
    }).observe(__ctx.ed, { childList: true, subtree: true });
  
}
