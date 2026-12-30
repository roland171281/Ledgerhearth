'use strict';

/** Shared content-search request lifecycle coverage. */
const test = require('node:test');
const assert = require('node:assert/strict');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('content search controller cancels superseded requests and ignores stale results', async () => {
  const { createContentSearchController } = await import('../public/js/components/content-search-controller.js');
  const completed = [];
  const signals = [];
  let loadingCalls = 0;
  const controller = createContentSearchController(({ query, signal }) => {
    signals.push(signal);
    if (query === 'old') return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
    return Promise.resolve({ query });
  }, 0);
  controller.schedule({
    query: 'old', onLoading: () => { loadingCalls += 1; },
    onResults: (result) => completed.push(result.query),
  });
  await wait(5);
  controller.schedule({
    query: 'new', onLoading: () => { loadingCalls += 1; },
    onResults: (result) => completed.push(result.query),
  });
  await wait(5);
  assert.equal(signals[0].aborted, true);
  assert.equal(loadingCalls, 2);
  assert.deepEqual(completed, ['new']);
  controller.cancel();
});

test('content search controller cancels a pending debounce', async () => {
  const { createContentSearchController } = await import('../public/js/components/content-search-controller.js');
  let calls = 0;
  const controller = createContentSearchController(async () => { calls += 1; }, 50);
  controller.schedule({ query: 'cancel me' });
  controller.cancel();
  await wait(60);
  assert.equal(calls, 0);
});

test('content search controller reports active request errors', async () => {
  const { createContentSearchController } = await import('../public/js/components/content-search-controller.js');
  const errors = [];
  const controller = createContentSearchController(async () => { throw new Error('search failed'); }, 0);
  controller.schedule({ query: 'failure', onError: (error) => errors.push(error.message) });
  await wait(5);
  assert.deepEqual(errors, ['search failed']);
  controller.cancel();
});
