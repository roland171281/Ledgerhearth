'use strict';

/**
 * Factory module createTaskOverlay: functions (task-fn-02).
 */

import { runBuildInit01 } from './build/build-init-01.js';
import { runBuildInit02 } from './build/build-init-02.js';
import { runBuildInit03 } from './build/build-init-03.js';

/** Installs extracted task overlay build functions. */
export function installTaskFn02(__ctx) {
  
  
  function buildOverlay(t) {
  const __lc = { t };

  runBuildInit01(__ctx, __lc);
  runBuildInit02(__ctx, __lc);
  runBuildInit03(__ctx, __lc);

}

  return { buildOverlay };
}
