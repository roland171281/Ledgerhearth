'use strict';

/** Factory module createPagesEditor; decomposed implementation lives in ./pages-editor. */

import { buildEditor } from './rich-editor.js';
import { iconSvg } from '../core/icons.js';
import { tr } from '../core/format.js';
import { installPageEditorSession } from './pages-editor/page-editor-session.js';
import { installPageCollectionActions } from './pages-editor/page-collection-actions.js';
import { installPageOrderActions } from './pages-editor/page-order-actions.js';
import { mountPageEditor } from './pages-editor/page-editor-mount.js';

/**
 * Reusable page tabs widget: a vertical page rail plus one rich-text editor.
 *
 * Entity-agnostic: the host supplies persistence via callbacks, so the same
 * component can drive project description pages, task notes or day notes.
 * The rich-text editor instance is built once and content is swapped with
 * setValue(), keeping selection/image overlays (and drafts) intact.
 *
 * @param {object} opts
 * @param {HTMLElement} opts.host             container (innerHTML is replaced)
 * @param {Array} opts.pages                  [{ id, title, content }]
 * @param {string} [opts.activeId]
 * @param {boolean} [opts.readOnly]
 * @param {boolean} [opts.keepToolbarReadOnly] Keep the toolbar mounted while locked.
 * @param {() => string|null} [opts.getProjectId]
 * @param {() => Promise<object>} opts.onCreate
 * @param {(id: string, patch: object) => Promise<any>} opts.onSave
 * @param {(id: string) => Promise<object>} [opts.onReload]  load latest page on conflict
 * @param {(page: object) => Promise<boolean>} [opts.onDelete]  false = keep
 * @param {(ids: string[]) => Promise<Array>} [opts.onReorder]  persist page order
 * @param {() => Promise<Array>} [opts.onReadOrder]  refresh order after concurrent updates
 * @param {(pages: Array) => void} [opts.onLocalChange]
 */
/** Factory createPagesEditor (decomposed into ./pages-editor). */
export function createPagesEditor({
  host,
  pages = [],
  activeId = null,
  readOnly = false,
  keepToolbarReadOnly = false,
  getProjectId = null,
  getLinkContext = null,
  onInternalLink = null,
  onCreate = null,
  onSave = null,
  onReload = null,
  onDelete = null,
  onReorder = null,
  onReadOrder = null,
  onLocalChange = null,
} = {}) {
  // One factory instance owns this context. The returned handle and installed
  // listeners close over its page records, editor state, and mounted DOM.
  const __ctx = {
    host,
    pages,
    activeId,
    readOnly,
    keepToolbarReadOnly,
    getProjectId,
    getLinkContext,
    onInternalLink,
    onCreate,
    onSave,
    onReload,
    onDelete,
    onReorder,
    onReadOrder,
    onLocalChange,
    tr,
    iconSvg,
    buildEditor,
  };
  for (const install of [installPageEditorSession, installPageCollectionActions, installPageOrderActions]) {
    Object.assign(__ctx, install(__ctx));
  }
  mountPageEditor(__ctx);


  return {
    getActiveId: () => __ctx.currentId,
    getPages: () => __ctx.list,
    getEditorElement: () => __ctx.editor.element,
    getRailElement: () => __ctx.railEl,
    setPages: __ctx.setPages,
    setReadOnly(readOnly) {
      readOnly = !!readOnly;
      if (__ctx.readOnly === readOnly) return;
      if (readOnly && __ctx.keyboardReorderId) __ctx.finishKeyboardReorder(false);
      __ctx.readOnly = readOnly;
      __ctx.titleInput.readOnly = __ctx.readOnly;
      __ctx.editor.setReadOnly(__ctx.readOnly);
      __ctx.renderList();
    },
    select: __ctx.select,
    flush: __ctx.flush,
    dispose: () => __ctx.disposePageDragDiagnostics?.(),
    focusTitle: () => { __ctx.titleInput.focus(); __ctx.titleInput.select(); },
    focusEditor: () => __ctx.editor.focus(),
  };
}
