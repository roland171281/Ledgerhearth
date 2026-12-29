'use strict';

import { api } from '../core/api.js';
import { iconSvg } from '../core/icons.js';
import { tr } from '../core/format.js';
import * as pasteHelpers from './rich-editor/paste-sanitizer.js';
import * as mathDom from './rich-editor/math-dom.js';
import * as editorHelpers from './rich-editor/editor-helpers.js';
import * as screenshot from './rich-editor/screenshot.js';
import { highlightCodeBlocks } from './rich-editor/syntax-highlight.js';
import { renderMermaidBlocks, getSelectedMermaidPreview, clearMermaidSelection, selectMermaidPreview, mermaidSourceForPreview, removeMermaidBlock } from './rich-editor/mermaid-render.js';
import { installMermaidClipboard } from './rich-editor/mermaid-clipboard.js';
import { installMermaidKeyboard } from './rich-editor/mermaid-keyboard.js';
import { installCodeKeyboard } from './rich-editor/code-keyboard.js';
import { installCoreHistory } from './rich-editor/fn-core-history.js';
import { installFormatting } from './rich-editor/fn-formatting.js';
import { installTextColor } from './rich-editor/fn-text-color.js';
import { installInlineFormat } from './rich-editor/fn-inline-format.js';
import { installHighlight } from './rich-editor/fn-highlight.js';
import { installPasteBar } from './rich-editor/fn-paste-bar.js';
import { installTablesSelect } from './rich-editor/fn-tables-select.js';
import { installTablesStructure } from './rich-editor/fn-tables-structure.js';
import { installTablesUi } from './rich-editor/fn-tables-ui.js';
import { installCodeBar } from './rich-editor/fn-code-bar.js';
import { installTablesActions } from './rich-editor/fn-tables-actions.js';
import { installBlocks } from './rich-editor/fn-blocks.js';
import { installLists } from './rich-editor/fn-lists.js';
import { installApplyBlock } from './rich-editor/fn-apply-block.js';
import { installLinks } from './rich-editor/fn-links.js';
import { installInternalLinks } from './rich-editor/fn-internal-links.js';
import { installLinkDialog } from './rich-editor/fn-link-dialog.js';
import { installMathCore } from './rich-editor/fn-math-core.js';
import { installMathBar } from './rich-editor/fn-math-bar.js';
import { installMathTyping } from './rich-editor/fn-math-typing.js';
import { installMathClipboard } from './rich-editor/fn-math-clipboard.js';
import { installImages } from './rich-editor/fn-images.js';
import { installMenuBubble } from './rich-editor/fn-menu-bubble.js';
import { installInlineCode } from './rich-editor/fn-inline-code.js';
import { runInit01 } from './rich-editor/init-01.js';
import { runInit02 } from './rich-editor/init-02.js';
import { runInit03Main as runInit03 } from './rich-editor/init-03-main.js';
import { runInit04 } from './rich-editor/init-04.js';
import { runInit05 } from './rich-editor/init-05.js';
import { runInit06Main as runInit06 } from './rich-editor/init-06-main.js';
import { runInit07 } from './rich-editor/init-07.js';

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
} = {}) {
  const __ctx = {
    wrap, getHtml, setHtml, getProjectId, getTaskId, getLinkContext, onInternalLink, readOnly,
    api, iconSvg, tr, highlightCodeBlocks, renderMermaidBlocks,
    getSelectedMermaidPreview, clearMermaidSelection, selectMermaidPreview, mermaidSourceForPreview, removeMermaidBlock,
    ...pasteHelpers, ...mathDom, ...editorHelpers, ...screenshot,
  };
  Object.defineProperty(__ctx, 'shotPoll', {
    get() { return screenshot.isShotBusy() ? true : null; },
  });
  for (const install of [installCoreHistory, installFormatting, installTextColor, installInlineFormat, installHighlight, installPasteBar, installTablesSelect, installTablesStructure, installTablesUi, installCodeBar, installTablesActions, installBlocks, installLists, installApplyBlock, installLinks, installInternalLinks, installLinkDialog, installMathCore, installMathBar, installMathTyping, installMathClipboard, installImages, installMenuBubble, installInlineCode]) Object.assign(__ctx, install(__ctx));
  runInit01(__ctx);
  runInit02(__ctx);
  runInit03(__ctx);
  installMermaidClipboard(__ctx);
  installMermaidKeyboard(__ctx);
  installCodeKeyboard(__ctx);
  runInit04(__ctx);
  runInit05(__ctx);
  runInit06(__ctx);
  runInit07(__ctx);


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
  };
}

export { buildEditor };
