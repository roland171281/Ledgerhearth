'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createUpdateChecker, compareVersions, normalizeVersion } = require('../server/update-check');

function fakeFetch(payload, calls) {
  return async (url) => {
    calls.push(url);
    return { ok: true, json: async () => payload };
  };
}

test('update check: release comparison, release notes and cache', async () => {
  const calls = [];
  const checker = createUpdateChecker({
    repo: 'owner/repo',
    cacheMs: 60_000,
    fetchImpl: fakeFetch([{
      tag_name: 'v0.3.0',
      name: '0.3.0',
      body: '- Upgrade function',
      published_at: '2026-12-10T10:00:00Z',
      html_url: 'https://example.test/release',
      prerelease: false,
      draft: false,
    }], calls),
  });

  const first = await checker.check({ currentVersion: '0.2.0' });
  assert.equal(first.updateAvailable, true);
  assert.equal(first.latest.tag, 'v0.3.0');
  assert.equal(first.latest.body, '- Upgrade function');
  assert.equal(calls.length, 1);

  // Cached result: no second network call.
  await checker.check({ currentVersion: '0.2.0' });
  assert.equal(calls.length, 1);

  // Force bypasses the cache.
  await checker.check({ currentVersion: '0.2.0', force: true });
  assert.equal(calls.length, 2);
  assert.equal(compareVersions('v0.3.0', '0.2.9') > 0, true);
  assert.equal(compareVersions('0.3.0-beta', '0.3.0') < 0, true);
  assert.equal(compareVersions('0.3.0-alpha', '0.3.0-beta') < 0, true);
  assert.equal(normalizeVersion('v1.2.3'), '1.2.3');
});

test('update check: falls back to tags and fails silently', async () => {
  const calls = [];
  const checker = createUpdateChecker({
    repo: 'owner/repo',
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('/releases')) return { ok: true, json: async () => [] };
      return { ok: true, json: async () => [{ name: 'v0.3.0' }, { name: 'v0.5.0-beta' }, { name: 'v0.4.0' }] };
    },
  });
  const tagResult = await checker.check({ currentVersion: '0.3.0' });
  assert.equal(tagResult.latest.version, '0.4.0', 'tags are sorted by semver and pre-releases are skipped');
  assert.equal(tagResult.updateAvailable, true);
  assert.equal(calls.length, 2);

  const failing = createUpdateChecker({
    repo: 'owner/repo',
    fetchImpl: async () => { throw new Error('offline'); },
  });
  const failed = await failing.check({ currentVersion: '0.2.0' });
  assert.equal(failed.updateAvailable, false);
  assert.match(failed.error, /offline/);
});

test('update check: can be disabled without network access', async () => {
  const calls = [];
  const checker = createUpdateChecker({
    enabled: false,
    fetchImpl: fakeFetch([], calls),
  });
  const result = await checker.check({ currentVersion: '0.2.0' });
  assert.equal(result.enabled, false);
  assert.equal(result.latest, null);
  assert.equal(calls.length, 0);
});
