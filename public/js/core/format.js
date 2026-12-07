'use strict';

const $ = (sel) => document.querySelector(sel);
const i18n = window.i18n;
const tr = (key, vars) => i18n.t(key, vars);
const trn = (key, count, vars) => i18n.tn(key, count, vars);
const uid = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const todayStr = () => localDateStr(new Date());
function localDateStr(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function fmtDate(iso) { return i18n.formatDate(iso); }

/* Short date for lists: "23.12.", with year only for a different year */
function fmtDateShort(iso) { return i18n.formatDateShort(iso); }
function fmtTime(isoTs) { return i18n.formatTime(isoTs); }

/* ---------- Persistence ---------- */
// Mutations are sent to the server granularly via the API.

/* ---------- Tasks ---------- */


function fmtHours(h) {
  // Always exactly one decimal, localized (e.g. "2,0h" / "2.0h").
  return i18n.formatHours(h);
}

function prioClass(p) {
  // Mirrored scale: P1-2 = critical/high, P3 = medium, P4-5 = low
  if (p <= 2) return 'p-high';
  if (p === 3) return 'p-medium';
  if (p >= 4) return 'p-low';
  return '';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export { $, i18n, tr, trn, uid, todayStr, localDateStr, fmtDate, fmtDateShort, fmtTime, fmtHours, prioClass, escapeHtml };
