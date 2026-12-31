'use strict';

/**
 * Compose the task overlay shell from its ordered build installers.
 */

import { createTaskOverlayShellAndListField } from './build/task-overlay-shell-and-list-field.js';
import { installTaskOverlayMetadataFields } from './build/task-overlay-metadata-fields.js';
import { installTaskOverlayStatusAndPanels } from './build/task-overlay-status-and-panels.js';

/** Installs extracted task overlay build functions. */
export function installTaskOverlayBuilder(__ctx) {
  
  
  function buildOverlay(t) {
  const __lc = { t };

  createTaskOverlayShellAndListField(__ctx, __lc);
  installTaskOverlayMetadataFields(__ctx, __lc);
  installTaskOverlayStatusAndPanels(__ctx, __lc);

}

  return { buildOverlay };
}
