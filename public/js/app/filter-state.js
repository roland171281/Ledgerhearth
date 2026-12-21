'use strict';

/**
 * Filter state facade bridging the filter-bar component to main's mutable state.
 */

/** Creates filter state getters/setters backed by the given context. */
export function createFilterState(__ctx) {
  return {
    get tags() { return __ctx.tags; }, set tags(v) { __ctx.tags = v; },
    get search() { return __ctx.search; }, set search(v) { __ctx.search = v; },
    get lists() { return __ctx.lists; }, set lists(v) { __ctx.lists = v; },
    get panelOpen() { return __ctx.panelOpen; }, set panelOpen(v) { __ctx.panelOpen = v; },
    get tagQuery() { return __ctx.tagQuery; }, set tagQuery(v) { __ctx.tagQuery = v; },
    get refocus() { return __ctx.refocus; }, set refocus(v) { __ctx.refocus = v; },
  };
}
