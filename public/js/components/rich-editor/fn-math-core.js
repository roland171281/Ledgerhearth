'use strict';

/**
 * Rich editor module: math-core
 */

export function installMathCore(__ctx) {
  
    function closeMathPop(restoreFocus = false, keepEl = null) {
      const old = __ctx.wrap.querySelector('.math-pop');
      if (old) old.remove();
      if (__ctx.mathPopAbort) { try { __ctx.mathPopAbort.abort(); } catch {} __ctx.mathPopAbort = null; }
      __ctx.mathPopTarget = null;
      // Drop stale empty placeholders when a formula editor closes/opens elsewhere.
      for (const n of [...__ctx.ed.querySelectorAll(__ctx.MATH_SELECTOR)]) {
        if (n !== keepEl && !(n.getAttribute('data-tex') || '').trim()) {
          if (n.isConnected) n.remove();
        }
      }
      if (restoreFocus) { try { __ctx.ed.focus({ preventScroll: true }); } catch { __ctx.ed.focus(); } }
    }
  
  
  
    function caretAfterNode(node) {
      if (!node || !node.isConnected) { __ctx.ed.focus(); return; }
      __ctx.ed.focus();
      if (node.getAttribute('data-math') === 'block') {
        let next = node.nextElementSibling;
        if (!next) {
          next = document.createElement('p');
          next.innerHTML = '<br>';
          node.parentNode.insertBefore(next, node.nextSibling);
        }
        if (next && next.tagName === 'P') {
          const r = document.createRange();
          r.selectNodeContents(next);
          r.collapse(true);
          const s = window.getSelection();
          if (s) { s.removeAllRanges(); s.addRange(r); __ctx.saveSel(); }
          return;
        }
      }
      const r = document.createRange();
      try { r.setStartAfter(node); r.collapse(true); } catch { return; }
      const s = window.getSelection();
      if (s) { s.removeAllRanges(); s.addRange(r); __ctx.saveSel(); }
    }
  
  
  
    function insertMathNode(display) {
      if (__ctx.readOnly) return null;
      __ctx.ed.focus();
      __ctx.restoreSel();
      __ctx.ensureCaret();
      const sel = window.getSelection();
      const range = sel && sel.rangeCount && __ctx.selValid(sel.getRangeAt(0)) ? sel.getRangeAt(0).cloneRange() : null;
      const node = document.createElement(display ? 'div' : 'span');
      node.setAttribute('data-math', display ? 'block' : 'inline');
      node.setAttribute('data-tex', '');
  
      if (display) {
        let top = null;
        if (range) {
          let n = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
          while (n && n.parentElement && n.parentElement !== __ctx.ed) n = n.parentElement;
          if (n && n.parentElement === __ctx.ed) top = n;
        }
        if (top) {
          const isEmptyPara = !top.textContent.trim() && !top.querySelector('img, hr, svg, [data-math]') &&
            (top.tagName === 'P' || top.tagName === 'DIV');
          if (isEmptyPara) top.replaceWith(node);
          else top.parentNode.insertBefore(node, top.nextSibling);
        } else {
          __ctx.ed.appendChild(node);
        }
        if (!node.nextElementSibling || node.nextElementSibling.getAttribute('data-math') === 'block') {
          const p = document.createElement('p');
          p.innerHTML = '<br>';
          node.parentNode.insertBefore(p, node.nextSibling);
        }
      } else if (range) {
        let n = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
        const blocked = n && n.closest && (n.closest('pre') || n.closest('code') || n.closest(__ctx.MATH_SELECTOR));
        if (blocked) {
          const p = document.createElement('p');
          p.appendChild(node);
          const top = n.closest('pre, blockquote, p, h1, h2, h3');
          if (top && top.parentElement === __ctx.ed) top.parentNode.insertBefore(p, top.nextSibling);
          else if (top && top.closest('li')) top.closest('li').after(p);
          else __ctx.ed.appendChild(p);
        } else {
          if (!range.collapsed) range.deleteContents();
          range.insertNode(node);
        }
      } else {
        let p = __ctx.ed.querySelector('p:last-of-type');
        if (!p) { p = document.createElement('p'); __ctx.ed.appendChild(p); }
        p.appendChild(node);
      }
      __ctx.hydrateMathNode(node);
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.saveSel();
      __ctx.openMathBar(node, { isNew: true });
      return node;
    }
  
  
  
    function applyMathValue(el, display, tex, { isNew = false } = {}) {
      if (!el || !el.isConnected) return null;
      if (!isNew) __ctx.ensureHistoryBase();
      if (!tex) {
        el.remove();
        __ctx.setHtml(__ctx.currentHtml());
        if (!isNew) __ctx.commitHistory();
        __ctx.updateBlockLabel();
        return null;
      }
      const currentDisplay = el.getAttribute('data-math') === 'block';
      let target = el;
      if (display !== currentDisplay) {
        const replacement = document.createElement(display ? 'div' : 'span');
        replacement.setAttribute('data-math', display ? 'block' : 'inline');
        replacement.setAttribute('data-tex', tex);
        replacement.textContent = tex;
        if (display) {
          let top = el;
          while (top && top.parentElement && top.parentElement !== __ctx.ed) top = top.parentElement;
          if (top && top.parentElement === __ctx.ed) {
            const onlyMath = top.tagName === 'P' && top.firstElementChild === el && top.children.length === 1 &&
              [...top.childNodes].every((n) => n === el || (n.nodeType === 3 && !n.textContent.trim()));
            if (onlyMath) {
              top.replaceWith(replacement);
            } else {
              el.remove();
              if (top.tagName === 'P' && !top.querySelector('img, br, hr, [data-math]') && !top.textContent.trim()) top.innerHTML = '<br>';
              top.parentNode.insertBefore(replacement, top.nextSibling);
            }
            if (!replacement.nextElementSibling || replacement.nextElementSibling.getAttribute('data-math') === 'block') {
              const p = document.createElement('p');
              p.innerHTML = '<br>';
              replacement.parentNode.insertBefore(p, replacement.nextSibling);
            }
          } else {
            el.replaceWith(replacement);
          }
          target = replacement;
        } else {
          const p = document.createElement('p');
          p.appendChild(replacement);
          el.replaceWith(p);
          target = replacement;
        }
      } else {
        el.setAttribute('data-tex', tex);
        el.textContent = tex;
      }
      target.setAttribute('data-math', display ? 'block' : 'inline');
      target.setAttribute('data-tex', tex);
      __ctx.hydrateMathNode(target);
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBlockLabel();
      return target;
    }

  return { closeMathPop, caretAfterNode, insertMathNode, applyMathValue };
}
