'use strict';

/**
 * Composes the day-view renderer and its per-render context.
 */

import { installDayCommentPanels } from './render/day-comment-panels.js';
import { installDayViewLayout } from './render/day-view-layout.js';
import { installDayActivitySections } from './render/day-activity-sections.js';
import { installDayViewControls } from './render/day-view-controls.js';
import { installDayNotesOverlay } from './render/day-notes-overlay.js';

/** Installs day view rendering functions. */
export function installDayViewRenderer(__ctx) {
   // Today: one toggle for all inline comment panels
  
  function renderDay(main, dateStr) {
  const __lc = { main, dateStr };
  Object.assign(__lc, installDayCommentPanels(__ctx, __lc));
  installDayViewLayout(__ctx, __lc);
  installDayActivitySections(__ctx, __lc);
  installDayViewControls(__ctx, __lc);
  installDayNotesOverlay(__ctx, __lc);

}

  return { renderDay };
}
