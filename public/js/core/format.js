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

/* Kurzes Datum für Listen: „23.12.“, nur bei anderem Jahr mit Jahr */
function fmtDateShort(iso) { return i18n.formatDateShort(iso); }
function fmtTime(isoTs) { return i18n.formatTime(isoTs); }

/* ---------- Persistenz ---------- */
// Mutationen werden granular über window.api an den Server gesendet.

/* ---------- Aufgaben ---------- */


function fmtHours(h) {
  // Always exactly one decimal, localized (e.g. "2,0h" / "2.0h").
  return i18n.formatHours(h);
}

function prioClass(p) {
  // Gespiegelte Skala: P1–2 = kritisch/hoch, P3 = mittel, P4–5 = niedrig
  if (p <= 2) return 'p-high';
  if (p === 3) return 'p-medium';
  if (p >= 4) return 'p-low';
  return '';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export { $, i18n, tr, trn, uid, todayStr, localDateStr, fmtDate, fmtDateShort, fmtTime, fmtHours, prioClass, escapeHtml };
