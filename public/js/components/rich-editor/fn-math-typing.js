'use strict';

/**
 * Rich editor module: math-typing
 */

export function installMathTyping(__ctx) {
  
  
    function replaceTextRangeWithMath(node, start, end, tex) {
      __ctx.ensureHistoryBase();
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      const math = document.createElement('span');
      math.setAttribute('data-math', 'inline');
      math.setAttribute('data-tex', tex);
      math.textContent = tex;
      range.deleteContents();
      range.insertNode(math);
      __ctx.hydrateMathNode(math);
      const nr = document.createRange();
      nr.setStartAfter(math);
      nr.collapse(true);
      const s = window.getSelection();
      if (s) { s.removeAllRanges(); s.addRange(nr); }
      __ctx.saveSel();
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBlockLabel();
    }
  
  
  
    function convertBlockToMath(block, tex) {
      __ctx.ensureHistoryBase();
      const node = document.createElement('div');
      node.setAttribute('data-math', 'block');
      node.setAttribute('data-tex', tex);
      node.textContent = tex;
      block.replaceWith(node);
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      node.parentNode.insertBefore(p, node.nextSibling);
      __ctx.hydrateMathNode(node);
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.placeCaret(p, true);
      __ctx.saveSel();
      __ctx.updateBlockLabel();
    }
  
  
  
    function startEmptyBlockMath(block) {
      __ctx.ensureHistoryBase();
      const node = document.createElement('div');
      node.setAttribute('data-math', 'block');
      node.setAttribute('data-tex', '');
      block.replaceWith(node);
      if (!node.nextElementSibling) {
        const p = document.createElement('p');
        p.innerHTML = '<br>';
        node.parentNode.insertBefore(p, node.nextSibling);
      }
      __ctx.hydrateMathNode(node);
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.openMathBar(node, { isNew: true });
    }
  
  
  
    /** Converts freshly typed $…$, \(…\), $$…$$ or \[…\] into math nodes. */
    function maybeConvertMathTyping() {
      if (__ctx.readOnly) return false;
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !sel.isCollapsed || !__ctx.selValid(sel.getRangeAt(0))) return false;
      const r = sel.getRangeAt(0);
      if (r.startContainer.nodeType !== 3) return false;
      const node = r.startContainer;
      const offset = r.startOffset;
      const parent = node.parentElement;
      if (!parent || !__ctx.ed.contains(node)) return false;
      if (parent.closest('pre, code, ' + __ctx.MATH_SELECTOR)) return false;
  
      const block = __ctx.currentBlock();
      if (block && block.parentElement === __ctx.ed && block.tagName !== 'PRE') {
        const full = block.textContent;
        const bm = full.match(/^\$\$([\s\S]+)\$\$$/) || full.match(/^\\\[([\s\S]+)\\\]$/);
        if (bm && bm[1].trim()) {
          __ctx.convertBlockToMath(block, bm[1].trim());
          return true;
        }
      }
  
      const before = node.textContent.slice(0, offset);
      // \( ... \)
      if (before.endsWith('\\)')) {
        const open = before.lastIndexOf('\\(');
        if (open >= 0 && before.length - 2 > open + 2) {
          const tex = before.slice(open + 2, before.length - 2).trim();
          if (tex) {
            __ctx.replaceTextRangeWithMath(node, open, offset, tex);
            return true;
          }
        }
      }
      // $ ... $
      if (before.endsWith('$') && !before.endsWith('$$')) {
        const m = before.match(/(^|[^\\$])\$([^$\n]+)\$$/);
        if (m) {
          const inner = m[2];
          if (inner && !/^\s|\s$/.test(inner) && inner.length <= 4096) {
            const open = m.index + m[1].length;
            __ctx.replaceTextRangeWithMath(node, open, offset, inner.trim());
            return true;
          }
        }
      }
      return false;
    }
  
  
  
    function neighborMathFromCaret(range, dir) {
      const neighborFrom = (parent, idx, direction) => {
        let i = direction > 0 ? idx : idx - 1;
        while (i >= 0 && i < parent.childNodes.length) {
          const node = parent.childNodes[i];
          if (node.nodeType === 3) {
            if (node.textContent.length > 0) return null;
            i += direction > 0 ? 1 : -1;
            continue;
          }
          if (node.nodeType !== 1) { i += direction > 0 ? 1 : -1; continue; }
          if (__ctx.isMathEl(node)) return node;
          if (node.tagName === 'BR') return null;
          // Inline wrapper that contains only one formula (e.g. strong > math).
          const mathKids = node.querySelectorAll ? [...node.querySelectorAll(__ctx.MATH_SELECTOR)] : [];
          if (mathKids.length === 1 && !node.textContent.replace(mathKids[0].getAttribute('data-tex') || '', '').trim()) {
            return mathKids[0];
          }
          return null;
        }
        if (parent && parent !== __ctx.ed && parent.nodeType === 1) {
          const grand = parent.parentNode;
          if (!grand) return null;
          const pIdx = [...grand.childNodes].indexOf(parent);
          return neighborFrom(grand, direction > 0 ? pIdx + 1 : pIdx, direction);
        }
        return null;
      };
      let container = range.startContainer;
      const offset = range.startOffset;
      if (container.nodeType === 3) {
        const text = container.textContent;
        if (dir < 0 && offset > 0) return null;
        if (dir > 0 && offset < text.length) return null;
        const parent = container.parentNode;
        if (!parent) return null;
        const idx = [...parent.childNodes].indexOf(container);
        return neighborFrom(parent, dir > 0 ? idx + 1 : idx, dir);
      }
      if (container.nodeType === 1) {
        return neighborFrom(container, offset, dir);
      }
      return null;
    }

  return { replaceTextRangeWithMath, convertBlockToMath, startEmptyBlockMath, maybeConvertMathTyping, neighborMathFromCaret };
}
