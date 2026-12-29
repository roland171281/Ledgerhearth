'use strict';

/**
 * Composes the day-view renderer and its per-render context.
 */

import { installDayCommentPanels } from './render/day-comment-panels.js';
import { runRenderInit01 } from './render/render-init-01.js';
import { installDayActivitySections } from './render/day-activity-sections.js';
import { runRenderInit03 } from './render/render-init-03.js';
import { installDayNotesOverlay } from './render/day-notes-overlay.js';

/** Installs day view rendering functions. */
export function installDayViewRenderer(__ctx) {
   // Today: one toggle for all inline comment panels
  
  function renderDay(main, dateStr) {
  const __lc = { main, dateStr };
  Object.assign(__lc, installDayCommentPanels(__ctx, __lc));
  runRenderInit01(__ctx, __lc);
  installDayActivitySections(__ctx, __lc);
  runRenderInit03(__ctx, __lc);
  installDayNotesOverlay(__ctx, __lc);

}

  return { renderDay };
}
