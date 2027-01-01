'use strict';

/** Clipboard and atomic-selection behavior for Mermaid editor blocks. */

/** Installs Mermaid copy/cut/delete handlers on the shared editor context. */
export function installMermaidClipboard(__ctx) {
  const clipboardData = (preview) => {
    const pre = __ctx.mermaidSourceForPreview(preview);
    const src = pre ? ((pre.querySelector('code') || pre).textContent || '').replace(/\u00a0/g, ' ').trim() : '';
    const escaped = src.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return { src, html: `<pre><code class="language-mermaid">${escaped}</code></pre>` };
  };

  const rangeData = () => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!__ctx.ed.contains(range.commonAncestorContainer)) return null;
    const previews = [...__ctx.ed.querySelectorAll('.mermaid-preview')].filter((preview) => range.intersectsNode(preview));
    if (!previews.length) return null;
    const holder = document.createElement('div');
    holder.appendChild(range.cloneContents());
    holder.querySelectorAll('[data-mermaid-pad]').forEach((pad) => pad.remove());
    holder.querySelectorAll('.mermaid-preview').forEach((preview) => {
      const own = __ctx.mermaidSourceForPreview?.(preview);
      if (own) preview.replaceWith(own.cloneNode(true));
      else preview.replaceWith(document.createRange().createContextualFragment(clipboardData(preview).html));
    });
    holder.querySelectorAll('pre').forEach((pre) => {
      pre.classList.remove('mermaid-source-collapsed', 'mermaid-source-open');
      pre.removeAttribute('contenteditable');
      if (!pre.classList.length) pre.removeAttribute('class');
    });
    return { html: holder.innerHTML, text: holder.textContent || '' };
  };

  function writeClipboard(event, data) {
    if (!data || !event.clipboardData) return false;
    event.preventDefault();
    event.clipboardData.setData('text/plain', data.src !== undefined ? data.src : data.text);
    event.clipboardData.setData('text/html', data.html);
    return true;
  }

  __ctx.ed.addEventListener('copy', (event) => {
    const preview = __ctx.getSelectedMermaidPreview?.(__ctx.ed);
    writeClipboard(event, preview ? clipboardData(preview) : rangeData());
  });

  __ctx.ed.addEventListener('cut', (event) => {
    if (__ctx.readOnly) { event.preventDefault(); return; }
    const preview = __ctx.getSelectedMermaidPreview?.(__ctx.ed);
    const ranged = preview ? null : rangeData();
    const data = preview ? clipboardData(preview) : ranged;
    if (data) writeClipboard(event, data);
    else if (!preview) return;
    __ctx.ensureHistoryBase();
    if (preview) __ctx.removeMermaidBlock(preview);
    else window.getSelection().getRangeAt(0).deleteContents();
    __ctx.setHtml(__ctx.currentHtml());
    const fallback = __ctx.ed.querySelector('p,li,h1,h2,h3,h4,h5,h6,pre,blockquote') || __ctx.ed;
    __ctx.placeCaretAtEnd(fallback);
    __ctx.commitHistory();
  });

  __ctx.ed.addEventListener('keydown', (event) => {
    if (__ctx.readOnly) return;
    const selected = !__ctx.imgCur && __ctx.getSelectedMermaidPreview
      ? __ctx.getSelectedMermaidPreview(__ctx.ed)
      : null;
    if (!selected) return;
    event.stopImmediatePropagation();
    if ((event.ctrlKey || event.metaKey) && ['c', 'C', 'x', 'X'].includes(event.key)) {
      event.preventDefault();
      const cut = event.key === 'x' || event.key === 'X';
      __ctx.ed.focus();
      const ok = document.execCommand(cut ? 'cut' : 'copy');
      if (cut && !ok && selected.isConnected) {
        __ctx.ensureHistoryBase();
        __ctx.removeMermaidBlock(selected);
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
      }
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      __ctx.ensureHistoryBase();
      const { root } = __ctx.removeMermaidBlock(selected);
      __ctx.setHtml(__ctx.currentHtml());
      if (root) __ctx.placeCaretAtEnd(root);
      __ctx.commitHistory();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      __ctx.clearMermaidSelection(__ctx.ed);
      return;
    }
    if (event.key === 'Enter' || event.key.length === 1 || event.key.startsWith('Arrow') ||
        ['Home', 'End', 'PageUp', 'PageDown', 'Tab'].includes(event.key)) {
      __ctx.clearMermaidSelection(__ctx.ed);
    }
  });
}
