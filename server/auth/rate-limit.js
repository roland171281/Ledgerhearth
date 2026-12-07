'use strict';

/**
 * Simple sliding-window in-memory rate limiter for authentication endpoints.
 */
function createRateLimiter({ windowMs = 60_000, max = 30 } = {}) {
  const buckets = new Map();

  function check(key) {
    const now = Date.now();
    const k = String(key || 'unknown');
    let hits = buckets.get(k);
    if (!hits) {
      hits = [];
      buckets.set(k, hits);
    }
    const cutoff = now - windowMs;
    while (hits.length > 0 && hits[0] <= cutoff) hits.shift();
    if (hits.length >= max) {
      return false;
    }
    hits.push(now);
    // Keep map bounded if many distinct IPs connect over time.
    if (buckets.size > 5000) {
      for (const [bk, arr] of buckets) {
        if (!arr.length || arr[arr.length - 1] <= cutoff) buckets.delete(bk);
      }
    }
    return true;
  }

  return { check };
}

module.exports = { createRateLimiter };
