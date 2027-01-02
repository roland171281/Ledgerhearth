'use strict';

/**
 * Builds the project overlay DOM and its per-overlay context.
 */

import { installProjectOverlayDescription } from './project-overlay-description.js';
import { initializeProjectOverlayShell } from './project-overlay-shell.js';
import { initializeProjectOverlayActions } from './project-overlay-actions.js';
import { initializeProjectOverlayTaskPicker } from './project-overlay-task-picker.js';
import { initializeProjectOverlayPanels } from './project-overlay-panels.js';

/** Installs extracted project overlay functions. */
export function installProjectOverlayBuilder(__ctx) {
  
  
    function build(project) {
  const __lc = { project };
  Object.assign(__lc, installProjectOverlayDescription(__ctx, __lc));
  initializeProjectOverlayShell(__ctx, __lc);
  initializeProjectOverlayActions(__ctx, __lc);
  initializeProjectOverlayTaskPicker(__ctx, __lc);
  initializeProjectOverlayPanels(__ctx, __lc);

  
      return {
        root: __lc.root,
        builtFor: __lc.project.id,
        els: __lc.els,
        flushPages: () => __lc.pagesEditor?.flush?.(),
        disposePages: () => __lc.pagesEditor?.dispose?.(),
        disposeDescription: () => __lc.dispose?.(),
        disposeSearch: () => __lc.descriptionSearchCleanup?.(),
        disposeMenu: () => __lc.disposeMenu?.(),
        restoreMaximizedCard: () => __lc.restoreMaximizedCard?.() || false,
        syncDescription: (p) => __lc.mountDescription(p),
        getActivePageId: () => __lc.pagesEditor?.getActiveId?.() || null,
        selectPage: (pageId) => __lc.pagesEditor?.select?.(pageId),
        backlinks: __lc.backlinks,
      };
}

  return { build };
}
