'use strict';

/** Factory module createPagesEditor; decomposed implementation lives in ./pages-editor. */

import { buildEditor } from './rich-editor.js';
import { iconSvg } from '../core/icons.js';
import { tr } from '../core/format.js';
import { installPagesFn01 } from './pages-editor/pages-fn-01.js';
import { installPagesFn02 } from './pages-editor/pages-fn-02.js';
import { runPagesInit01 } from './pages-editor/pages-init-01.js';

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
 * @param {() => string|null} [opts.getProjectId]
 * @param {() => Promise<object>} opts.onCreate
 * @param {(id: string, patch: object) => Promise<any>} opts.onSave
 * @param {(id: string) => Promise<object>} [opts.onReload]  load latest page on conflict
 * @param {(page: object) => Promise<boolean>} [opts.onDelete]  false = keep
 * @param {(pages: Array) => void} [opts.onLocalChange]
 */
/** Factory createPagesEditor (decomposed into ./pages-editor). */
export function createPagesEditor({
  host,
  pages = [],
  activeId = null,
  readOnly = false,
  getProjectId = null,
  getLinkContext = null,
  onInternalLink = null,
  onCreate = null,
  onSave = null,
  onReload = null,
  onDelete = null,
  onLocalChange = null,
} = {}) {
  const __ctx = {
    host,
    pages,
    activeId,
    readOnly,
    getProjectId,
    getLinkContext,
    onInternalLink,
    onCreate,
    onSave,
    onReload,
    onDelete,
    onLocalChange,
    tr,
    iconSvg,
    buildEditor,
  };
  for (const install of [installPagesFn01, installPagesFn02]) Object.assign(__ctx, install(__ctx));
  runPagesInit01(__ctx);


  return {
    getActiveId: () => __ctx.currentId,
    getPages: () => __ctx.list,
    setPages: __ctx.setPages,
    select: __ctx.select,
    flush: __ctx.flush,
    focusTitle: () => { __ctx.titleInput.focus(); __ctx.titleInput.select(); },
    focusEditor: () => __ctx.editor.focus(),
  };
}
