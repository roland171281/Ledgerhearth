/*
 * Lightweight i18n service (no build step).
 *
 * German is the source language: dictionaries are gettext-style maps from the
 * German UI string to its translation. Missing translations fall back to the
 * German key, so the UI never renders a raw technical key.
 *
 * The module works in the browser (exposes `window.i18n`) and in Node
 * (`module.exports = { createI18n, de, en }`, used by unit tests).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = {
      createI18n: api.createI18n,
      de: require('../../locales/de.js'),
      en: require('../../locales/en.js'),
    };
  } else {
    const locales = root.__MYTODOS_LOCALES || { de: {}, en: {} };
    root.i18n = api.createI18n({ locales, storage: root.localStorage, documentRef: root.document });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_LOCALE = 'de';
  const AVAILABLE = [
    { id: 'de', label: 'Deutsch' },
    { id: 'en', label: 'English' },
  ];

  function normalizeLocale(value) {
    return String(value || '').trim().toLowerCase().split('-')[0];
  }

  function interpolate(text, vars) {
    if (!vars) return text;
    return String(text).replace(/\{(\w+)\}/g, (m, name) => (
      vars[name] === undefined || vars[name] === null ? '' : String(vars[name])
    ));
  }

  function parseIsoDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function createI18n({ locales = {}, locale, storage, documentRef } = {}) {
    const dictionaries = {
      de: locales.de || {},
      en: locales.en || {},
    };

    function detectLocale() {
      if (locale && dictionaries[normalizeLocale(locale)]) return normalizeLocale(locale);
      try {
        const stored = normalizeLocale(storage && storage.getItem('locale'));
        if (stored && dictionaries[stored]) return stored;
      } catch { /* storage may be unavailable */ }
      const lang = normalizeLocale(documentRef && documentRef.documentElement && documentRef.documentElement.lang);
      if (lang && dictionaries[lang]) return lang;
      return DEFAULT_LOCALE;
    }

    let current = detectLocale();
    const listeners = new Set();

    function hasLocale(id) {
      return Object.prototype.hasOwnProperty.call(dictionaries, id);
    }

    function rawLookup(localeId, key) {
      const table = dictionaries[localeId];
      if (!table) return undefined;
      return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
    }

    function t(key, vars) {
      const k = String(key);
      let text = rawLookup(current, k);
      if (text === undefined) text = rawLookup(DEFAULT_LOCALE, k);
      if (text === undefined) text = k;
      return interpolate(text, vars);
    }

    function tn(key, count, vars = {}) {
      const n = Number(count) || 0;
      const rule = new Intl.PluralRules(current).select(n);
      const suffix = rule === 'one' ? 'one' : 'other';
      return t(`${key}.${suffix}`, { ...vars, count: n });
    }

    function setLocale(next, { persist = true } = {}) {
      const id = normalizeLocale(next);
      if (!hasLocale(id) || id === current) return current;
      current = id;
      if (persist) {
        try { storage && storage.setItem('locale', id); } catch { /* ignore */ }
      }
      if (documentRef && documentRef.documentElement) {
        documentRef.documentElement.lang = id;
      }
      for (const fn of listeners) fn(current);
      return current;
    }

    function onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }

    function getLocale() {
      return current;
    }

    function availableLocales() {
      return AVAILABLE.slice();
    }

    function formatDate(iso) {
      const d = parseIsoDate(iso);
      if (!d) return '';
      return new Intl.DateTimeFormat(current, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(d);
    }

    function formatDateShort(iso) {
      const d = parseIsoDate(iso);
      if (!d) return '';
      const sameYear = d.getFullYear() === new Date().getFullYear();
      return new Intl.DateTimeFormat(current, {
        day: '2-digit',
        month: '2-digit',
        ...(sameYear ? {} : { year: '2-digit' }),
      }).format(d);
    }

    function formatTime(isoTs) {
      if (!isoTs) return '';
      const d = new Date(isoTs);
      if (Number.isNaN(d.getTime())) return '';
      const date = new Intl.DateTimeFormat(current, { day: '2-digit', month: '2-digit' }).format(d);
      const time = new Intl.DateTimeFormat(current, { hour: '2-digit', minute: '2-digit' }).format(d);
      return `${date} ${time}`;
    }

    function formatWeekdayShort(date) {
      return new Intl.DateTimeFormat(current, { weekday: 'short' }).format(date);
    }

    function formatHours(value) {
      const n = Math.round((Number(value) || 0) * 10) / 10;
      const num = new Intl.NumberFormat(current, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(n);
      return num + 'h';
    }

    function errorMessage(err) {
      if (err && err.code) {
        const key = 'errors.' + err.code;
        const translated = rawLookup(current, key);
        if (translated !== undefined) return translated;
      }
      return (err && err.message) || '';
    }

    // Keep <html lang> in sync with the initial locale.
    if (documentRef && documentRef.documentElement) {
      documentRef.documentElement.lang = current;
    }

    return {
      t,
      tn,
      setLocale,
      getLocale,
      onChange,
      availableLocales,
      formatDate,
      formatDateShort,
      formatTime,
      formatWeekdayShort,
      formatHours,
      errorMessage,
      // Test/debug helpers.
      hasKey: (key, localeId = current) => rawLookup(localeId, key) !== undefined,
    };
  }

  return { createI18n };
});
