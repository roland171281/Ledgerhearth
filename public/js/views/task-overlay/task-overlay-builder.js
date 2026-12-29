'use strict';

/**
 * Compose the task overlay shell from its ordered build installers.
 */

import { createTaskOverlayShellAndListField } from './build/task-overlay-shell-and-list-field.js';
import { runBuildInit02 } from './build/build-init-02.js';
import { runBuildInit03 } from './build/build-init-03.js';

/** Installs extracted task overlay build functions. */
export function installTaskOverlayBuilder(__ctx) {
  
  
  function buildOverlay(t) {
  const __lc = { t };

  createTaskOverlayShellAndListField(__ctx, __lc);
  runBuildInit02(__ctx, __lc);
  runBuildInit03(__ctx, __lc);

}

  return { buildOverlay };
}
