'use strict';

/**
 * Rich editor input, clipboard, and paste handling
 */

export function installEditorInputHandlers(__ctx) {
  
  
    __ctx.ed.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'historyUndo') { e.preventDefault(); __ctx.undo(); }
      else if (e.inputType === 'historyRedo') { e.preventDefault(); __ctx.redo(); }
      else __ctx.prepareHeadingDelete(e);
    });
  
  
    __ctx.ed.addEventListener('input', () => {
      __ctx.cleanupEmptyHeadings();
      __ctx.highlightCodeBlocks(__ctx.ed);
      __ctx.renderMermaidBlocks(__ctx.ed);
      if (__ctx.maybeConvertMathTyping()) { __ctx.updateSlash(); __ctx.updateBlockLabel(); return; }
      __ctx.scheduleHistory(); __ctx.updateSlash(); __ctx.updateBlockLabel();
      if (__ctx.tableBarEl && !__ctx.tableBarEl.hidden) __ctx.positionTableBar();
      if (__ctx.codeBarEl && !__ctx.codeBarEl.hidden) __ctx.positionCodeBar();
    });
  
  
    __ctx.ed.addEventListener('keyup', (e) => {
      if (e.key !== 'Escape' && (!__ctx.menuState || __ctx.menuState.mode !== 'slash')) __ctx.updateSlash();
      __ctx.updateBlockLabel();
    });
  
  
  
    document.addEventListener('selectionchange', () => {
      if (!__ctx.ed.isConnected) return;
      const s = window.getSelection();
      if (s && s.rangeCount && __ctx.selValid(s.getRangeAt(0))) {
        __ctx.savedRange = s.getRangeAt(0).cloneRange();
        __ctx.updateBubble();
        __ctx.updateBlockLabel();
        __ctx.updateTableBar();
        __ctx.updateCodeBar();
        if (__ctx.pasteState) __ctx.positionPasteBar();
        if (__ctx.menuState && __ctx.menuState.mode === 'slash' && !__ctx.ed.contains(s.getRangeAt(0).startContainer)) __ctx.closeMenu();
      } else {
        __ctx.bubbleEl.hidden = true;
        __ctx.hideTableBar();
        __ctx.hideCodeBar();
        if (__ctx.menuState && __ctx.menuState.mode === 'slash') __ctx.closeMenu();
      }
    });
  
  
  
    document.addEventListener('mousedown', (e) => {
      if (!__ctx.ed.isConnected) return;
      if (__ctx.menuState && !__ctx.menuEl.contains(e.target) && !e.target.closest('.toolbar .tb-btn[data-menu]')) __ctx.closeMenu();
      if (__ctx.pasteState && !__ctx.pasteBarEl.contains(e.target)) __ctx.dismissPaste();
      if (__ctx.codeLangMenuEl && !__ctx.codeLangMenuEl.hidden && !__ctx.codeBarEl.contains(e.target)) __ctx.hideCodeLangMenu();
      if (__ctx.getSelectedMermaidPreview && !e.target.closest('.mermaid-preview')) __ctx.clearMermaidSelection(__ctx.ed);
    });
  
  
  
    window.addEventListener('scroll', (e) => {
      if (!__ctx.ed.isConnected) return;
      if (__ctx.menuState && e.target !== __ctx.menuEl) __ctx.repositionMenu();
      if (!__ctx.bubbleEl.hidden) __ctx.updateBubble();
      if (__ctx.pasteState) __ctx.positionPasteBar();
      if (__ctx.tableBarEl && !__ctx.tableBarEl.hidden) __ctx.positionTableBar();
      if (__ctx.codeBarEl && !__ctx.codeBarEl.hidden) __ctx.positionCodeBar();
    }, true);
  
  
    window.addEventListener('resize', () => {
      if (!__ctx.ed.isConnected) return;
      if (__ctx.menuState) __ctx.repositionMenu();
      if (!__ctx.bubbleEl.hidden) __ctx.updateBubble();
      if (__ctx.pasteState) __ctx.positionPasteBar();
      if (__ctx.tableBarEl && !__ctx.tableBarEl.hidden) __ctx.positionTableBar();
      if (__ctx.codeBarEl && !__ctx.codeBarEl.hidden) __ctx.positionCodeBar();
    });
  
  
  
    __ctx.applyClipboardImageWidth = () => {
      if (!__ctx.clipboardImage) return;
      const imgs = [...__ctx.ed.querySelectorAll('img')];
      const img = imgs[imgs.length - 1];
      if (!img) { __ctx.clipboardImage = null; return; }
      const apply = () => {
        if (__ctx.clipboardImage && img.naturalWidth === __ctx.clipboardImage.naturalWidth &&
            img.naturalHeight === __ctx.clipboardImage.naturalHeight && __ctx.clipboardImage.width) {
          img.style.width = __ctx.clipboardImage.width;
          const px = parseInt(__ctx.clipboardImage.width, 10);
          if (Number.isFinite(px)) img.setAttribute('width', String(px));
          __ctx.setHtml(__ctx.currentHtml());
        }
        __ctx.clipboardImage = null;
      };
      if (img.complete) apply(); else img.addEventListener('load', apply, { once: true });
    };
  
  
    __ctx.ed.addEventListener('copy', (e) => __ctx.handleMathClipboard(e, false));
  
  
    __ctx.ed.addEventListener('cut', (e) => __ctx.handleMathClipboard(e, true));
  
  
  
    // Insert images (paste & drop)
    __ctx.ed.addEventListener('paste', async (e) => {
      if (__ctx.readOnly) { e.preventDefault(); return; }
      const items = [...(e.clipboardData?.items || [])].filter((i) => i.type.startsWith('image/'));
      if (!items.length) {
        const rawText = e.clipboardData?.getData('text/plain') || '';
        const text = rawText.trim();
        // Bare URL in the clipboard -> insert it automatically as a link
        if (text && /^https?:\/\/\S+$/i.test(text)) {
          e.preventDefault();
          __ctx.saveSel();
          __ctx.restoreSel();
          __ctx.ensureHistoryBase();
          document.execCommand('insertHTML', false, `<a href="${text}" target="_blank">${text}</a>`);
          __ctx.setHtml(__ctx.currentHtml());
          __ctx.commitHistory();
          return;
        }
        // External HTML: sanitize and show the paste bar with rich/structure/text variants.
        const html = e.clipboardData?.getData('text/html') || '';
        if (html.trim()) {
          const sanitizedForTable = __ctx.sanitizePastedHtml(html);
          if (/<table[\s>]/i.test(sanitizedForTable)) {
            e.preventDefault();
            __ctx.saveSel();
            __ctx.restoreSel();
            __ctx.insertHtmlAsBlock(sanitizedForTable);
            return;
          }
        }
        if (text && (!html.trim() || __ctx.htmlToPlain(html).trim() === text)) {
          const tableHtml = __ctx.markdownTableToHtml(rawText);
          if (tableHtml) {
            e.preventDefault();
            __ctx.saveSel();
            __ctx.restoreSel();
            __ctx.insertHtmlAsBlock(tableHtml);
            return;
          }
        }
        if (html.trim() && /data-math\s*=/i.test(html)) {
          e.preventDefault();
          __ctx.saveSel();
          __ctx.restoreSel();
          __ctx.startPaste(html);
          return;
        }
        if (text && __ctx.textHasMathSyntax(rawText) && (!html.trim() || __ctx.htmlToPlain(html).trim() === text)) {
          e.preventDefault();
          __ctx.saveSel();
          __ctx.restoreSel();
          __ctx.ensureHistoryBase();
          __ctx.insertPastedMathText(rawText);
          __ctx.setHtml(__ctx.currentHtml());
          __ctx.commitHistory();
          __ctx.updateBlockLabel();
          return;
        }
        if (html.trim()) {
          e.preventDefault();
          __ctx.saveSel();
          __ctx.restoreSel();
          __ctx.startPaste(html);
        }
        return;
      }
      e.preventDefault();
      __ctx.saveSel();
      for (const item of items) {
        const file = item.getAsFile();
        if (file) await __ctx.insertImageFile(file, (html) => { __ctx.ensureHistoryBase(); __ctx.restoreSel(true); document.execCommand('insertHTML', false, html); __ctx.setHtml(__ctx.currentHtml()); __ctx.applyClipboardImageWidth(); __ctx.commitHistory(); }, __ctx.getProjectId, __ctx.getTaskId);
      }
    });
  
  
  
    // Internal links use app navigation; all other links use the external opener.
    __ctx.ed.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a || !__ctx.ed.contains(a)) return;
      if (__ctx.openInternalLink(a, e)) return;
      if (a.href) {
        e.preventDefault();
        e.stopPropagation();
        __ctx.api.openExternal(a.href);
      }
    });
  
  
  
    // Native image drag is disabled; file drops still use the dashed target.
    __ctx.ed.addEventListener('dragover', (e) => {
      if (__ctx.readOnly) { __ctx.ed.classList.remove('drop-active'); return; }
      e.preventDefault();
      const types = e.dataTransfer ? [...e.dataTransfer.types] : [];
      if (types.includes('Files')) __ctx.ed.classList.add('drop-active');
    });
  
  
    __ctx.ed.addEventListener('dragleave', () => __ctx.ed.classList.remove('drop-active'));
  
  
    __ctx.ed.addEventListener('dragstart', (e) => {
      if (e.target.closest && e.target.closest('img')) e.preventDefault();
    });
  
  
    __ctx.ed.addEventListener('drop', async (e) => {
      if (__ctx.readOnly) { e.preventDefault(); __ctx.ed.classList.remove('drop-active'); return; }
      e.preventDefault();
      __ctx.ed.classList.remove('drop-active');
      __ctx.saveSel();
      const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
      for (const f of files) {
        await __ctx.insertImageFile(f, (html) => { __ctx.ensureHistoryBase(); __ctx.restoreSel(true); document.execCommand('insertHTML', false, html); __ctx.setHtml(__ctx.currentHtml()); __ctx.commitHistory(); }, __ctx.getProjectId, __ctx.getTaskId);
      }
    });
  
}
