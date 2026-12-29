'use strict';

/**
 * Builds the project overlay DOM and its per-overlay context.
 */

import { installProjectOverlayDescription } from './project-overlay-description.js';
import { initializeProjectOverlayShell } from './project-overlay-shell.js';
import { runBuildInit02 } from './build/build-init-02.js';
import { runBuildInit03 } from './build/build-init-03.js';

/** Installs extracted project overlay functions. */
export function installProjectOverlayBuilder(__ctx) {
  
  
    function build(project) {
  const __lc = { project };
  Object.assign(__lc, installProjectOverlayDescription(__ctx, __lc));
  initializeProjectOverlayShell(__ctx, __lc);
  runBuildInit02(__ctx, __lc);
  runBuildInit03(__ctx, __lc);

  
      return {
        root: __lc.root,
        builtFor: __lc.project.id,
        els: __lc.els,
        flushPages: () => __lc.pagesEditor?.flush?.(),
        syncDescription: (p) => __lc.mountDescription(p),
        getActivePageId: () => __lc.pagesEditor?.getActiveId?.() || null,
        selectPage: (pageId) => __lc.pagesEditor?.select?.(pageId),
        backlinks: __lc.backlinks,
      };
}

  return { build };
}
