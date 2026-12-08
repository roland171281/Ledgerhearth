'use strict';

const crypto = require('crypto');

/** Valid task lists (GTD workflow). */
const LISTS = new Set(['inbox', 'working', 'backlog', 'waiting', 'done']);

/** ISO date (YYYY-MM-DD) used by diary/work-log endpoints. */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Local user roles. Admin is an administrative role, not data access. */
const USER_ROLES = new Set(['admin', 'member']);

/** Supported UI locales and themes. */
const SUPPORTED_LOCALES = new Set(['de', 'en']);
const SUPPORTED_THEMES = new Set(['light', 'dark', 'warm', 'nord', 'ozean', 'wald', 'mitternacht', 'rose', 'contrast']);
const SUPPORTED_FONT_SIZES = new Set(['small', 'normal', 'large', 'xlarge']);
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

/** Short, collision-resistant IDs for rows created by the app. */
function uid(prefix = 't') {
  return prefix + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

/** Normalizes tags from an array or comma-separated string, deduping case-insensitively. */
function normTags(tags) {
  if (!tags) return [];
  const arr = Array.isArray(tags) ? tags : String(tags).split(',');
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const t = String(item || '').trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** Clamps work hours to 0..24 and rounds to quarter hours. */
function clampHours(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(24, Math.round(n * 4) / 4));
}

/** Clamps priority to 1..5 (P1 = critical ... P5 = low) and maps legacy values. */
function clampPriority(val) {
  // Legacy values (>5, old 0-10 scale) are mapped semantically:
  // 6→3, 7→2, 8→2, 9→1, 10→1 (old "high" → new "critical").
  const n = Math.round(Number(val));
  if (!Number.isFinite(n) || n < 1) return 5;
  if (n > 5) return Math.max(1, Math.min(5, 6 - Math.round(n / 2)));
  return n;
}

module.exports = {
  LISTS,
  DATE_RE,
  USER_ROLES,
  SUPPORTED_LOCALES,
  SUPPORTED_THEMES,
  SUPPORTED_FONT_SIZES,
  HEX_COLOR_RE,
  uid,
  normTags,
  clampHours,
  clampPriority,
};
