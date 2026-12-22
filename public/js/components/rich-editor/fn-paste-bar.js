'use strict';

/**
 * Rich editor module: paste-bar
 */

export function installPasteBar(__ctx) {
  
    function dismissPaste() {
      __ctx.pasteState = null;
      __ctx.pasteBarEl.hidden = true;
    }
  
  
    function positionPasteBar() {
      if (!__ctx.pasteState || !__ctx.pasteState.nodes.length) return;
      const last = __ctx.pasteState.nodes[__ctx.pasteState.nodes.length - 1];
      if (!last || !last.isConnected) { __ctx.dismissPaste(); return; }
      __ctx.ensurePositioned();
      const range = document.createRange();
      range.selectNode(last);
      const rect = range.getBoundingClientRect();
      const wr = __ctx.wrap.getBoundingClientRect();
      __ctx.pasteBarEl.hidden = false;
      const bw = __ctx.pasteBarEl.offsetWidth || 320;
      const bh = __ctx.pasteBarEl.offsetHeight || 34;
      let left = rect.right - wr.left - bw;
      if (left < 8) left = Math.max(8, rect.left - wr.left);
      if (left + bw > wr.width - 8) left = wr.width - bw - 8;
      let top = rect.bottom - wr.top + 8;
      if (top + bh > wr.height - 8) top = rect.top - wr.top - bh - 8;
      __ctx.pasteBarEl.style.left = Math.max(8, left) + 'px';
      __ctx.pasteBarEl.style.top = Math.max(8, top) + 'px';
    }
  
  
    function applyPasteMode(mode) {
      const st = __ctx.pasteState;
      if (!st) return;
      for (const n of st.nodes) { if (n.parentNode) n.parentNode.removeChild(n); }
      st.nodes = [];
  
      const frag = document.createDocumentFragment();
      if (mode === 'text') {
        const lines = st.variants.text.split('\n');
        lines.forEach((line, i) => {
          if (i) frag.appendChild(document.createElement('br'));
          if (line) frag.appendChild(document.createTextNode(line));
        });
      } else {
        const tpl = document.createElement('template');
        tpl.innerHTML = st.variants[mode];
        while (tpl.content.firstChild) frag.appendChild(tpl.content.firstChild);
      }
  
      const nodes = [...frag.childNodes];
      if (st.marker && st.marker.parentNode) st.marker.parentNode.insertBefore(frag, st.marker);
      else if (st.afterNode && st.afterNode.parentNode === st.parent) st.parent.insertBefore(frag, st.afterNode);
      else st.parent.appendChild(frag);
      st.nodes = nodes;
      if (st.marker) { st.marker.remove(); st.marker = null; }
      st.active = mode;
  
      for (const btn of __ctx.pasteBarEl.querySelectorAll('button[data-paste]')) {
        btn.classList.toggle('active', btn.dataset.paste === mode);
      }
      if (nodes.length) {
        const caret = document.createRange();
        caret.setStartAfter(nodes[nodes.length - 1]);
        caret.collapse(true);
        const sel = window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(caret); }
      }
      __ctx.hydrateMath(__ctx.ed);
      __ctx.applyAllTableSizing();
      __ctx.highlightCodeBlocks?.(__ctx.ed);
      __ctx.renderMermaidBlocks?.(__ctx.ed);
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.positionPasteBar();
    }
  
  
    function startPaste(html) {
      if (__ctx.readOnly) return;
      __ctx.ensureCaret();
      __ctx.ed.focus();
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      __ctx.ensureHistoryBase();
      const range = sel.getRangeAt(0).cloneRange();
      range.deleteContents();
      const marker = document.createComment('paste');
      range.insertNode(marker);
      let parent = marker.parentNode;
      let afterNode = marker.nextSibling;
      const sanitized = __ctx.sanitizePastedHtml(html);
      // Pasting a block (e.g. a Mermaid <pre>) inside a paragraph must split the
      // paragraph, not nest the block inside <p>.
      if (parent && parent.tagName === 'P' && parent.parentElement === __ctx.ed &&
          /<(?:pre|table|div|p|ul|ol|blockquote|h[1-6]|hr)[\s>]/i.test(sanitized)) {
        const tail = document.createElement('p');
        let n = marker.nextSibling;
        while (n) { const next = n.nextSibling; tail.appendChild(n); n = next; }
        __ctx.ed.insertBefore(marker, parent.nextSibling);
        if (tail.childNodes.length) __ctx.ed.insertBefore(tail, marker.nextSibling);
        parent = __ctx.ed;
        afterNode = tail.parentNode === __ctx.ed ? tail : null;
      }
      __ctx.pasteState = {
        marker, parent, afterNode, nodes: [], active: null,
        variants: {
          rich: sanitized,
          structure: __ctx.structureOnly(sanitized),
          text: __ctx.htmlToPlain(html),
        },
      };
      __ctx.pasteBarEl.hidden = false;
      __ctx.applyPasteMode('rich');
    }
  
  
  return { dismissPaste, positionPasteBar, applyPasteMode, startPaste };
}
