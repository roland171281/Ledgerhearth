'use strict';

/**
 * Shared client UI state.
 *
 * The migration is incremental: new modules import their slice from here
 * instead of relying on globals in main.js.
 */

/** Day view: collapsed cards (work/extras/notes/done). */
export const collapsedDayCards = new Set();
