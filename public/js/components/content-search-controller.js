'use strict';

/**
 * Debounces configurable content searches and cancels superseded requests.
 */
const DEFAULT_SEARCH_DELAY_MS = 220;

/** @typedef {object} ContentSearchOptions
 * @property {string} query Query text; whitespace-only queries are ignored.
 * @property {string[]} [types] Content types allowed for this request.
 * @property {string|null} [projectId] Optional project scope.
 * @property {number} [limit] Maximum number of returned results.
 * @property {number} [offset] Result offset for pagination.
 * @property {number} [delayMs] Per-request debounce delay override.
 * @property {() => void} [onLoading] Called once when a request is scheduled.
 * @property {(result: object) => void} [onResults] Called for the active result.
 * @property {(error: Error) => void} [onError] Called for an active failure.
 */

/**
 * Creates one lifecycle controller for a content-search entry point.
 * @param {(options: object) => Promise<object>} search Performs a scoped search.
 * @param {number} [delayMs] Delay before the search starts.
 * @returns {{schedule: (options: ContentSearchOptions) => void, cancel: () => void}} Search lifecycle methods.
 */
export function createContentSearchController(search, delayMs = DEFAULT_SEARCH_DELAY_MS) {
  let timer = null;
  let controller = null;
  let generation = 0;

  /** Cancels the pending debounce and aborts its active request. */
  function cancel() {
    clearTimeout(timer);
    timer = null;
    generation += 1;
    controller?.abort();
    controller = null;
  }

  /**
   * Schedules one scoped request and ignores callbacks from superseded work.
   * @param {ContentSearchOptions} options Request scope, pagination and callbacks.
   */
  function schedule(options) {
    cancel();
    const query = String(options.query || '').trim();
    if (!query) return;
    const requestId = generation;
    options.onLoading?.();
    timer = setTimeout(async () => {
      controller = new AbortController();
      try {
        const result = await search({ ...options, query, signal: controller.signal });
        if (requestId === generation) options.onResults?.(result);
      } catch (error) {
        if (error.name !== 'AbortError' && requestId === generation) options.onError?.(error);
      }
    }, options.delayMs ?? delayMs);
  }

  return { schedule, cancel };
}
