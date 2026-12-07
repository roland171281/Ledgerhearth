'use strict';

import { api } from './api.js';

import { $, tr, i18n } from './format.js';
import { iconSvg } from './icons.js';

export function createPreferences({ getCurrentUser, setCurrentUser }) {
/* ---------- Akzentfarbe ---------- */
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)];
}
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
function mixHex(a, b, t) { // t = Anteil von b (0..1)
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}
function hexToRgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
function effectiveAccent() {
  const v = getComputedStyle(document.body).getPropertyValue('--accent').trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : '#4a7dff';
}
// Setzt die Akzentfarbe; `base` = hex oder null (Standard des Themes).
// Wichtig: auf <body> setzen, da `body.dark` eigene --accent-Werte definiert
// und Inline-Styles dort diese Überschreiben (auf <html> würden sie verdeckt).
function applyAccent(base) {
  const html = document.documentElement;
  const body = document.body;
  for (const el of [html, body]) {
    el.style.removeProperty('--accent');
    el.style.removeProperty('--accent-dark');
    el.style.removeProperty('--accent-ring');
  }
  if (!base) return;
  const dark = body.classList.contains('dark');
  const accent = dark ? mixHex(base, '#ffffff', 0.16) : base;
  const accentDark = dark ? mixHex(base, '#000000', 0.08) : mixHex(base, '#000000', 0.22);
  body.style.setProperty('--accent', accent);
  body.style.setProperty('--accent-dark', accentDark);
  body.style.setProperty('--accent-ring', hexToRgba(accent, 0.18));
}
let prefSyncTimer = null;
function syncPreference(patch) {
  if (!getCurrentUser()) return;
  clearTimeout(prefSyncTimer);
  prefSyncTimer = setTimeout(() => {
    api.updatePreferences(patch)
      .then((res) => { if (res && res.user) setCurrentUser(res.user); })
      .catch((e) => console.error('[prefs]', e));
  }, 150);
}

function setAccent(hex) {
  if (hex) localStorage.setItem('accent', hex);
  else localStorage.removeItem('accent');
  applyAccent(hex || null);
  syncPreference({ accent: hex || '' });
}

function applyTheme(dark, { persist = true, sync = true } = {}) {
  document.body.classList.toggle('dark', dark);
  const btn = $('#theme-btn');
  if (btn) {
    btn.innerHTML = `${iconSvg(dark ? 'sun' : 'moon', 'icon-theme button-icon')}${dark ? tr('Hell') : tr('Dark')}`;
    btn.title = tr('Hell/Dunkel umschalten');
  }
  if (persist) {
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* ignore */ }
  }
  // Keep the stored accent color adapted to the current theme.
  applyAccent(localStorage.getItem('accent') || null);
  if (/Windows/.test(navigator.userAgent) && api.setTitleBarOverlay) {
    api.setTitleBarOverlay({
      color: dark ? '#1a1c22' : '#f4f2ee',
      symbolColor: dark ? '#d7dade' : '#2c2f36',
      height: 34,
    }).catch(() => {});
  }
  if (sync) syncPreference({ theme: dark ? 'dark' : 'light' });
}

function applyStaticI18n() {
  const newBtn = $('#new-task-btn');
  if (newBtn) {
    newBtn.textContent = tr('Neue Aufgabe');
    newBtn.title = tr('Neue Aufgabe anlegen (direkt auf der Aufgabenseite)');
  }
  applyTheme(document.body.classList.contains('dark'), { persist: false, sync: false });
}

/** Applies server-synced user preferences after login/session bootstrap. */
function applyUserPreferences(user) {
  if (!user) return;
  if (user.locale) i18n.setLocale(user.locale);
  // Empty server values mean "no explicit choice" -> keep the local preference.
  const dark = user.theme ? user.theme === 'dark' : localStorage.getItem('theme') === 'dark';
  applyTheme(dark, { sync: false });
  if (user.accent) {
    try { localStorage.setItem('accent', user.accent); } catch { /* ignore */ }
    applyAccent(user.accent);
  } else {
    applyAccent(localStorage.getItem('accent') || null);
  }
}

  return { effectiveAccent, applyAccent, setAccent, applyTheme, applyStaticI18n, applyUserPreferences };
}
