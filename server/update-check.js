'use strict';

const DEFAULT_REPO = 'roland171281/Ledgerhearth';
const { getEnv } = require('./config/env');

function normalizeVersion(value) {
  return String(value || '').trim().replace(/^v/i, '');
}

function parseVersion(value) {
  const normalized = normalizeVersion(value);
  const [core, ...rest] = normalized.split('-');
  return {
    numbers: core.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : 0)),
    prerelease: rest.length ? rest.join('-') : null,
  };
}

function comparePrerelease(a, b) {
  if (!a && !b) return 0;
  if (!a) return 1; // A release is newer than its pre-release.
  if (!b) return -1;
  const left = a.split('.');
  const right = b.split('.');
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const l = left[i];
    const r = right[i];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    if (l === r) continue;
    const ln = /^\d+$/.test(l) ? Number(l) : null;
    const rn = /^\d+$/.test(r) ? Number(r) : null;
    if (ln !== null && rn !== null) return ln - rn;
    if (ln !== null) return -1; // Numeric identifiers sort before text.
    if (rn !== null) return 1;
    return l.localeCompare(r);
  }
  return 0;
}

function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (let i = 0; i < Math.max(left.numbers.length, right.numbers.length); i++) {
    const diff = (left.numbers[i] || 0) - (right.numbers[i] || 0);
    if (diff !== 0) return diff;
  }
  return comparePrerelease(left.prerelease, right.prerelease);
}

/**
 * GitHub release/tag checker with a short cache. It is deliberately
 * fail-silent: an unreachable GitHub must never break the admin UI.
 */
function createUpdateChecker(options = {}) {
  const repo = options.repo || getEnv('MYTODOS_UPDATE_REPO') || DEFAULT_REPO;
  const enabled = options.enabled !== undefined
    ? options.enabled
    : !/^(off|0|false|no)$/i.test(String(getEnv('MYTODOS_UPDATE_CHECK') || ''));
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const token = options.token !== undefined
    ? options.token
    : (getEnv('MYTODOS_UPDATE_TOKEN') || process.env.GITHUB_TOKEN || null);
  const cacheMs = Number(options.cacheMs || 10 * 60 * 1000);
  const errorCacheMs = Number(options.errorCacheMs || 60 * 1000);
  const timeoutMs = Number(options.timeoutMs || 5000);
  const includePrerelease = options.includePrerelease === true;
  let cache = null;

  async function fetchJson(url) {
    if (typeof fetchImpl !== 'function') throw new Error('fetch unavailable');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Ledgerhearth-update-check',
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetchImpl(url, { headers, signal: controller.signal });
      if (res.status === 404) {
        throw new Error('GitHub-Repository nicht gefunden oder privat (LEDGERHEARTH_UPDATE_TOKEN setzen)');
      }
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
    const candidates = (Array.isArray(tags) ? tags : [])
      .map((tag) => ({ tag, version: normalizeVersion(tag.name) }))
      .filter((entry) => includePrerelease || !entry.version.includes('-'))
      .sort((a, b) => compareVersions(b.version, a.version));
    const candidate = candidates[0];
    if (!candidate) throw new Error('No releases or tags found');
    return {
      version: candidate.version,
      tag: candidate.tag.name,
      name: candidate.tag.name,
      body: '',
      publishedAt: null,
      htmlUrl: null,
      prerelease: candidate.version.includes('-'),
    };
  }

  function cached() {
    if (!cache) return null;
    const ttl = cache.ttl || cacheMs;
    return Date.now() - cache.at < ttl ? cache.value : null;
  }

  async function check({ currentVersion, force = false } = {}) {
    if (!enabled) {
      const value = { enabled: false, checkedAt: new Date().toISOString(), repo, latest: null, updateAvailable: false };
      cache = { at: Date.now(), value, ttl: cacheMs };
      return value;
    }
    if (!force) {
      const hit = cached();
      if (hit) return hit;
    }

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
      cache = { at: Date.now(), value, ttl: cacheMs };
      return value;
    } catch (err) {
      // Keep the error visible in the System tab after the POST redirects to
      // GET /api/admin/system. Without this short-lived error cache the tab
      // would fall back to "not checked yet" and hide the real problem.
      const value = {
        enabled: true,
        checkedAt,
        repo,
        latest: null,
        updateAvailable: false,
        error: err.message || 'Update check failed',
      };
      cache = { at: Date.now(), value, ttl: errorCacheMs };
      return value;
    }
  }

  function peek() {
    return cached();
  }

  return { check, peek, repo, enabled };
}

module.exports = { createUpdateChecker, compareVersions, normalizeVersion };
