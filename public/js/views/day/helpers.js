'use strict';

/** Day view pure helpers. */

/** Sorts tasks by priority order (high, medium, low, none). */
export function byPriority(a, b) {
  return (a.priority || 5) - (b.priority || 5) || a.createdAt.localeCompare(b.createdAt);
}
