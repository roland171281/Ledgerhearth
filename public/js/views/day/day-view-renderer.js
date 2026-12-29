'use strict';

/**
 * Composes the day-view renderer and its per-render context.
 */

import { installRenderFn01 } from './render/render-fn-01.js';
import { runRenderInit01 } from './render/render-init-01.js';
import { runRenderInit02 } from './render/render-init-02.js';
import { runRenderInit03 } from './render/render-init-03.js';
import { runRenderInit04 } from './render/render-init-04.js';

/** Installs day view rendering functions. */
export function installDayViewRenderer(__ctx) {
   // Today: one toggle for all inline comment panels
  
  function renderDay(main, dateStr) {
  const __lc = { main, dateStr };
  Object.assign(__lc, installRenderFn01(__ctx, __lc));
  runRenderInit01(__ctx, __lc);
  runRenderInit02(__ctx, __lc);
  runRenderInit03(__ctx, __lc);
  runRenderInit04(__ctx, __lc);

}

  return { renderDay };
}
