'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { createI18n, de, en } = require('../public/js/core/i18n.js');

test('i18n: German source keys, English translations and interpolation', () => {
  const i = createI18n({ locales: { de, en }, locale: 'de' });

  assert.equal(i.t('Löschen'), 'Löschen');
  assert.equal(i.t('Wartet auf: {name}', { name: 'Max' }), 'Wartet auf: Max');
  assert.equal(i.getLocale(), 'de');

  assert.equal(i.setLocale('en'), 'en');
  assert.equal(i.t('Löschen'), 'Delete');
  assert.equal(i.t('Wartet auf: {name}', { name: 'Max' }), 'Waiting for: Max');
  assert.equal(i.t('Unbekannter Schlüssel'), 'Unbekannter Schlüssel');

  // API errors are localized by their stable code, with the server text as fallback.
  assert.match(i.errorMessage({ code: 'RATE_LIMITED', message: 'Zu viele' }), /Too many attempts/);
  assert.equal(i.errorMessage({ message: 'fallback text' }), 'fallback text');
});

test('i18n: formats dates and hours per locale', () => {
  const deI = createI18n({ locales: { de, en }, locale: 'de' });
  const enI = createI18n({ locales: { de, en }, locale: 'en' });

  assert.equal(deI.formatDate('2026-12-07'), '07.12.2026');
  assert.equal(enI.formatDate('2026-12-07'), '12/07/2026');
  assert.equal(deI.formatHours(2.5), '2,5h');
  assert.equal(enI.formatHours(2.5), '2.5h');
});

test('i18n: every tr() key used by the UI modules exists in the English dictionary', () => {
  const base = path.join(__dirname, '..', 'public', 'js');
  const files = [path.join(base, 'main.js')];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js') && !full.endsWith(path.join('core', 'i18n.js'))) files.push(full);
    }
  };
  walk(path.join(base, 'components'));
  walk(path.join(base, 'views'));

  const keys = new Set();
  const re = /\btr\(\s*(['"])((?:\\.|(?!\1).)*)\1/g;
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    let match;
    while ((match = re.exec(src))) {
      keys.add(match[2].replace(/\\'/g, "'").replace(/\\"/g, '"'));
    }
  }

  const missing = [...keys].filter((key) => !Object.prototype.hasOwnProperty.call(en, key));
  assert.deepEqual(missing, [], 'Missing English translations for: ' + missing.join(' | '));

  // German is the source language: a missing de entry falls back to the key.
  const deI = createI18n({ locales: { de, en }, locale: 'de' });
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(de, key)) {
      assert.equal(deI.t(key), key);
    }
  }
});
