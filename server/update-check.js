'use strict';

const DEFAULT_REPO = 'roland171281/myTODOs';

function normalizeVersion(value) {
  return String(value || '').trim().replace(/^v/i, '');
}

function compareVersions(a, b) {
  const parse = (value) => normalizeVersion(value)
    .split(/[.+-]/)
    .map((part) => (/^\d+$/.test(part) ? Number(part) : 0));
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * GitHub release/tag checker with a short cache. It is deliberately
 * fail-silent: an unreachable GitHub must never break the admin UI.
 */
function createUpdateChecker(options = {}) {
  const repo = options.repo || process.env.MYTODOS_UPDATE_REPO || DEFAULT_REPO;
  const enabled = options.enabled !== undefined
    ? options.enabled
    : !/^(off|0|false|no)$/i.test(String(process.env.MYTODOS_UPDATE_CHECK || ''));
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const cacheMs = Number(options.cacheMs || 10 * 60 * 1000);
  const timeoutMs = Number(options.timeoutMs || 5000);
  const includePrerelease = options.includePrerelease === true;
  let cache = null;

  async function fetchJson(url) {
    if (typeof fetchImpl !== 'function') throw new Error('fetch unavailable');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'myTODOS-update-check',
        },
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchLatest() {
    const releases = await fetchJson(`https://api.github.com/repos/${repo}/releases?per_page=10`);
    if (Array.isArray(releases)) {
      const release = releases.find((item) => !item.draft && (includePrerelease || !item.prerelease));
      if (release) {
        return {
          version: normalizeVersion(release.tag_name),
          tag: release.tag_name,
          name: release.name || release.tag_name,
          body: release.body || '',
          publishedAt: release.published_at || null,
          htmlUrl: release.html_url || null,
          prerelease: !!release.prerelease,
        };
      }
    }

    const tags = await fetchJson(`https://api.github.com/repos/${repo}/tags?per_page=20`);
    const tag = Array.isArray(tags) ? tags[0] : null;
    if (!tag) throw new Error('No releases or tags found');
    return {
      version: normalizeVersion(tag.name),
      tag: tag.name,
      name: tag.name,
      body: '',
      publishedAt: null,
      htmlUrl: null,
      prerelease: false,
    };
  }

  async function check({ currentVersion, force = false } = {}) {
    if (!enabled) {
      return { enabled: false, checkedAt: new Date().toISOString(), repo, latest: null, updateAvailable: false };
    }
    if (!force && cache && Date.now() - cache.at < cacheMs) return cache.value;

    const checkedAt = new Date().toISOString();
    try {
      const latest = await fetchLatest();
      const value = {
        enabled: true,
        checkedAt,
        repo,
        latest,
        updateAvailable: compareVersions(latest.version, currentVersion) > 0,
        error: null,
      };
      cache = { at: Date.now(), value };
      return value;
    } catch (err) {
      return {
        enabled: true,
        checkedAt,
        repo,
        latest: null,
        updateAvailable: false,
        error: err.message || 'Update check failed',
      };
    }
  }

  function peek() {
    return cache ? cache.value : null;
  }

  return { check, peek, repo, enabled };
}

module.exports = { createUpdateChecker, compareVersions, normalizeVersion };
