'use strict';

/**
 * Rich editor module: math-clipboard
 */

export function installMathClipboard(__ctx) {
  
  
    function removeMathNodeAt(node) {
      if (!node || !node.isConnected) return;
      __ctx.ensureHistoryBase();
      const parent = node.parentNode;
      const blockMode = node.getAttribute('data-math') === 'block';
      const next = node.nextSibling;
      const prev = node.previousSibling;
      node.remove();
      if (!parent || !parent.isConnected) return;
      if (!__ctx.ed.firstChild) __ctx.ed.innerHTML = __ctx.EMPTY_HTML;
      const emptied = parent.tagName === 'P' && !parent.childNodes.length;
      if (emptied) parent.innerHTML = '<br>';
      const r = document.createRange();
      if (emptied) {
        r.selectNodeContents(parent); r.collapse(true);
      } else if (next && next.isConnected) {
        r.setStartBefore(next); r.collapse(true);
      } else if (blockMode && prev && prev.isConnected && prev.nodeType === 1) {
        r.selectNodeContents(prev); r.collapse(false);
      } else if (parent === __ctx.ed && blockMode) {
        let fallback = __ctx.ed.querySelector(':scope > p');
        if (!fallback) {
          fallback = document.createElement('p'); fallback.innerHTML = '<br>';
          __ctx.ed.appendChild(fallback);
        }
        r.selectNodeContents(fallback); r.collapse(false);
      } else {
        r.selectNodeContents(parent); r.collapse(false);
      }
      const s = window.getSelection();
      if (s) { s.removeAllRanges(); s.addRange(r); }
      __ctx.saveSel();
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBlockLabel();
    }
  
  
  
    function caretAcrossBlockMath(math, dir) {
      let sib = dir < 0 ? math.previousElementSibling : math.nextElementSibling;
      while (sib && __ctx.isMathEl(sib)) {
        sib = dir < 0 ? sib.previousElementSibling : sib.nextElementSibling;
      }
      if (!sib) {
        if (dir > 0) {
          sib = document.createElement('p');
          sib.innerHTML = '<br>';
          math.parentNode.insertBefore(sib, math.nextSibling);
        } else return;
      }
      const r = document.createRange();
      r.selectNodeContents(sib);
      r.collapse(dir < 0);
      const s = window.getSelection();
      if (s) { s.removeAllRanges(); s.addRange(r); }
      __ctx.saveSel();
    }
  
  
  
    function setCaretBeforeOrAfter(node, after) {
      const r = document.createRange();
      try {
        if (after) r.setStartAfter(node); else r.setStartBefore(node);
        r.collapse(true);
      } catch { return; }
      const sel = window.getSelection();
      if (!sel) return;
      sel.removeAllRanges();
      sel.addRange(r);
      __ctx.saveSel();
    }
  
  
  
    function plainTextWithMathFromFragment(wrapper) {
      const clone = wrapper.cloneNode(true);
      for (const el of clone.querySelectorAll(__ctx.MATH_SELECTOR)) {
        const tex = el.getAttribute('data-tex') || el.textContent || '';
        const display = el.getAttribute('data-math') === 'block';
        el.replaceWith(document.createTextNode(display ? `$$${tex}$$` : `$${tex}$`));
      }
      return clone.textContent || '';
    }
  
  
  
    function textHasMathSyntax(text) {
      const src = String(text || '');
      if (/\$\$[\s\S]+?\$\$/.test(src)) return true;
      if (/\\\[[\s\S]+?\\\]/.test(src)) return true;
      if (/\\\([\s\S]+?\\\)/.test(src)) return true;
      return /(?:^|[^\\$])\$(?!\$)([^\s$](?:[^$\n]*[^\s$])?)\$(?![0-9$])/.test(src);
    }
  
  
  
    function plainTextToMathHtml(text) {
      const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const src = String(text || '').replace(/\r\n?/g, '\n');
      let out = '';
      let i = 0;
      const makeInline = (tex) => `<span data-math="inline" data-tex="${esc(tex)}">${esc(tex)}</span>`;
      while (i < src.length) {
        if (src.startsWith('\\(', i)) {
          const end = src.indexOf('\\)', i + 2);
          if (end > i + 2) {
            const tex = src.slice(i + 2, end).trim();
            if (tex) { out += makeInline(tex); i = end + 2; continue; }
          }
        }
        if (src[i] === '$' && src[i + 1] !== '$') {
          let j = i + 1;
          let close = -1;
          while (j < src.length) {
            if (src[j] === '\\') { j += 2; continue; }
            if (src[j] === '$') { close = j; break; }
            j++;
          }
          if (close > i + 1) {
            const inner = src.slice(i + 1, close);
            const next = src[close + 1] || '';
            if (inner && !/^\s|\s$/.test(inner) && !/[0-9]/.test(next)) {
              out += makeInline(inner);
              i = close + 1;
              continue;
            }
          }
        }
        if (src[i] === '\n') { out += '<br>'; i++; continue; }
        out += esc(src[i]);
        i++;
      }
      return out;
    }
  
  
  
    function insertPastedMathText(text) {
      __ctx.ed.focus();
      __ctx.restoreSel();
      __ctx.ensureCaret();
      const sel = window.getSelection();
      const raw = String(text || '').replace(/\r\n?/g, '\n');
      const blockMatch = raw.trim().match(/^\$\$([\s\S]+)\$\$$/) || raw.trim().match(/^\\\[([\s\S]+)\\\]$/);
      if (blockMatch && blockMatch[1].trim()) {
        const node = document.createElement('div');
        node.setAttribute('data-math', 'block');
        node.setAttribute('data-tex', blockMatch[1].trim());
        node.textContent = blockMatch[1].trim();
        const range = sel && sel.rangeCount && __ctx.selValid(sel.getRangeAt(0)) ? sel.getRangeAt(0) : null;
        let top = null;
        if (range) {
          let n = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
          while (n && n.parentElement && n.parentElement !== __ctx.ed) n = n.parentElement;
          if (n && n.parentElement === __ctx.ed) top = n;
        }
        if (top) {
          const isEmptyPara = !top.textContent.trim() && !top.querySelector('img, hr, svg, [data-math]') &&
            (top.tagName === 'P' || top.tagName === 'DIV');
          if (isEmptyPara) top.replaceWith(node); else top.parentNode.insertBefore(node, top.nextSibling);
        } else __ctx.ed.appendChild(node);
        let next = node.nextElementSibling;
        if (!next || __ctx.isMathEl(next)) {
          next = document.createElement('p'); next.innerHTML = '<br>';
          node.parentNode.insertBefore(next, node.nextSibling);
        }
        __ctx.hydrateMathNode(node);
        if (next.tagName === 'P') __ctx.placeCaret(next, true);
        __ctx.saveSel();
        return;
      }
      document.execCommand('insertHTML', false, __ctx.plainTextToMathHtml(raw));
      __ctx.hydrateMath(__ctx.ed);
      __ctx.saveSel();
    }
  
  
  
    // Copy/cut with math atoms stays canonical (`data-math`/`data-tex`, no KaTeX markup).
    function handleMathClipboard(e, cut) {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !__ctx.selValid(sel.getRangeAt(0))) return;
      const range = sel.getRangeAt(0);
      if (range.collapsed) return;
      const frag = range.cloneContents();
      const holder = document.createElement('div');
      holder.appendChild(frag);
      if (!holder.querySelector(__ctx.MATH_SELECTOR)) return;
      e.preventDefault();
      __ctx.canonicalHtmlFragment(holder);
      const plain = __ctx.plainTextWithMathFromFragment(holder);
      e.clipboardData.setData('text/html', holder.innerHTML);
      e.clipboardData.setData('text/plain', plain);
      if (!cut) return;
      __ctx.ensureHistoryBase();
      range.deleteContents();
      for (const p of __ctx.ed.querySelectorAll(':scope > p')) {
        if (!p.childNodes.length) p.innerHTML = '<br>';
      }
      if (!__ctx.ed.firstChild) __ctx.ed.innerHTML = __ctx.EMPTY_HTML;
      const r = document.createRange();
      r.selectNodeContents(__ctx.ed);
      r.collapse(true);
      // Prefer the collapsed position at the deletion point when still valid.
      if (range.startContainer && range.startContainer.isConnected && __ctx.ed.contains(range.startContainer)) {
        try { r.setStart(range.startContainer, range.startOffset); r.collapse(true); } catch {}
      }
      const s = window.getSelection();
      if (s) { s.removeAllRanges(); s.addRange(r); }
      __ctx.hideImgHandle();
      __ctx.saveSel();
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBlockLabel();
    }

  return { removeMathNodeAt, caretAcrossBlockMath, setCaretBeforeOrAfter, plainTextWithMathFromFragment, textHasMathSyntax, plainTextToMathHtml, insertPastedMathText, handleMathClipboard };
}
