'use strict';

import { createEditorRuntime } from './rich-editor/editor-runtime.js';

/**
 * Build the contenteditable rich-text editor for notes, descriptions and pages.
 * Feature modules receive a shared context object with DOM refs, state and actions;
 * wiring runs only after all feature installers have registered their methods.
 */
function buildEditor(wrap, getHtml, setHtml, {
  getProjectId = null,
  getTaskId = null,
  getLinkContext = null,
  onInternalLink = null,
  readOnly = false,
  keepToolbarReadOnly = false,
} = {}) {
  const __ctx = createEditorRuntime(wrap, getHtml, setHtml, {
    getProjectId, getTaskId, getLinkContext, onInternalLink, readOnly, keepToolbarReadOnly,
  });

  // Reusable handle for hosts that swap content in place (e.g. page tabs)
  // without rebuilding the editor and losing selection/image overlays.
  return {
    element: __ctx.ed,
    getValue: () => __ctx.currentHtml(),
    setValue(html) {
      __ctx.hideImgHandle();
      __ctx.closeMenu();
      __ctx.closeLinkPop();
      __ctx.closeAltPop();
      __ctx.closeMathPop();
      __ctx.dismissPaste();
      __ctx.hideTableBar();
      __ctx.hideCodeBar();
      __ctx.bubbleEl.hidden = true;
      __ctx.ed.innerHTML = html || __ctx.EMPTY_HTML;
      __ctx.hydrateMath(__ctx.ed);
      __ctx.applyWidthFallback();
      __ctx.highlightCodeBlocks(__ctx.ed);
      __ctx.renderMermaidBlocks(__ctx.ed);
      __ctx.resetHistory();
    },
    focus() { __ctx.ed.focus(); },
    setReadOnly(readOnly) {
      readOnly = !!readOnly;
      if (__ctx.readOnly === readOnly) return;
      if (readOnly) {
        __ctx.clearMermaidSelection(__ctx.ed);
        __ctx.closeMenu();
        __ctx.closeLinkPop();
        __ctx.closeAltPop();
        __ctx.closeMathPop();
        __ctx.dismissPaste();
        __ctx.hideTableBar();
        __ctx.hideCodeBar();
        __ctx.bubbleEl.hidden = true;
      }
      __ctx.readOnly = readOnly;
      __ctx.applyReadOnlyState();
    },
  };
}

export { buildEditor };
