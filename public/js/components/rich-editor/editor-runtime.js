/* Rich editor runtime composition. */
'use strict';

import { api } from '../../core/api.js';
import { iconSvg } from '../../core/icons.js';
import { tr } from '../../core/format.js';
import * as pasteHelpers from './paste-sanitizer.js';
import * as mathDom from './math-dom.js';
import * as editorHelpers from './editor-helpers.js';
import * as screenshot from './screenshot.js';
import { highlightCodeBlocks } from './syntax-highlight.js';
import { renderMermaidBlocks, getSelectedMermaidPreview, clearMermaidSelection, selectMermaidPreview, mermaidSourceForPreview, removeMermaidBlock, setMermaidSourceEditing } from './mermaid-render.js';
import { installMermaidClipboard } from './mermaid-clipboard.js';
import { installMermaidKeyboard } from './mermaid-keyboard.js';
import { installCodeKeyboard } from './code-keyboard.js';
import { installCoreHistory } from './fn-core-history.js';
import { installFormatting } from './fn-formatting.js';
import { installTextColor } from './fn-text-color.js';
import { installInlineFormat } from './fn-inline-format.js';
import { installHighlight } from './fn-highlight.js';
import { installPasteBar } from './fn-paste-bar.js';
import { installTablesSelect } from './fn-tables-select.js';
import { installTablesStructure } from './fn-tables-structure.js';
import { installTablesUi } from './fn-tables-ui.js';
import { installCodeBar } from './fn-code-bar.js';
import { installTablesActions } from './fn-tables-actions.js';
import { installBlocks } from './fn-blocks.js';
import { installLists } from './fn-lists.js';
import { installApplyBlock } from './fn-apply-block.js';
import { installLinks } from './fn-links.js';
import { installInternalLinks } from './fn-internal-links.js';
import { installLinkDialog } from './fn-link-dialog.js';
import { installMathCore } from './fn-math-core.js';
import { installMathBar } from './fn-math-bar.js';
import { installMathTyping } from './fn-math-typing.js';
import { installMathClipboard } from './fn-math-clipboard.js';
import { installImages } from './fn-images.js';
import { installMenuBubble } from './fn-menu-bubble.js';
import { installInlineCode } from './fn-inline-code.js';
import { initializeEditorSurface } from './editor-surface.js';
import { initializeEditorImageSelection } from './editor-image-selection.js';
import { installEditorImageMovement } from './editor-image-movement.js';
import { installEditorSelectionAndHistory } from './editor-selection-history.js';
import { installEditorTableResizing } from './editor-table-resizing.js';
import { installEditorCommandAndPopupState } from './editor-command-and-popup-state.js';
import { installEditorToolbarActions } from './editor-toolbar-actions.js';
import { installEditorKeyboardInteractions } from './editor-keyboard-interactions.js';
import { installEditorInputHandlers } from './editor-input-handlers.js';

/**
 * Compose and initialize one editor instance's shared runtime context.
 * @param {HTMLElement} wrap - Host element that contains the editor.
 * @param {() => string} getHtml - Returns the current host HTML value.
 * @param {(html: string) => void} setHtml - Persists editor HTML to the host.
 * @param {object} options - Project, task, link, and read-only options.
 * @returns {object} Per-instance context shared by the feature installers.
 */
function createEditorRuntime(wrap, getHtml, setHtml, {
  getProjectId = null,
  getTaskId = null,
  getLinkContext = null,
  onInternalLink = null,
  readOnly = false,
  keepToolbarReadOnly = false,
} = {}) {
  const __ctx = {
    wrap, getHtml, setHtml, getProjectId, getTaskId, getLinkContext, onInternalLink, readOnly, keepToolbarReadOnly,
    api, iconSvg, tr, highlightCodeBlocks, renderMermaidBlocks, setMermaidSourceEditing,
    getSelectedMermaidPreview, clearMermaidSelection, selectMermaidPreview, mermaidSourceForPreview, removeMermaidBlock,
    ...pasteHelpers, ...mathDom, ...editorHelpers, ...screenshot,
  };
  Object.defineProperty(__ctx, 'shotPoll', {
    get() { return screenshot.isShotBusy() ? true : null; },
  });
  for (const install of [installCoreHistory, installFormatting, installTextColor, installInlineFormat, installHighlight, installPasteBar, installTablesSelect, installTablesStructure, installTablesUi, installCodeBar, installTablesActions, installBlocks, installLists, installApplyBlock, installLinks, installInternalLinks, installLinkDialog, installMathCore, installMathBar, installMathTyping, installMathClipboard, installImages, installMenuBubble, installInlineCode]) Object.assign(__ctx, install(__ctx));
  initializeEditorSurface(__ctx);
  initializeEditorImageSelection(__ctx);
  installEditorImageMovement(__ctx);
  installEditorSelectionAndHistory(__ctx);
  Object.assign(__ctx, installEditorTableResizing(__ctx));
  installMermaidClipboard(__ctx);
  installMermaidKeyboard(__ctx);
  Object.assign(__ctx, installCodeKeyboard(__ctx));
  installEditorCommandAndPopupState(__ctx);
  installEditorToolbarActions(__ctx);
  installEditorKeyboardInteractions(__ctx);
  installEditorInputHandlers(__ctx);
  return __ctx;
}

export { createEditorRuntime };
