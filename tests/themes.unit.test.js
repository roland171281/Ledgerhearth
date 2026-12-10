'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core', 'themes.js'), 'utf8');
const modPromise = import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('themes: registry has unique ids, modes and preview colors', async () => {
  const { THEMES } = await modPromise;
  assert.deepEqual(THEMES.map((t) => t.id), ['light', 'dark', 'warm', 'nord', 'ozean', 'wald', 'mitternacht', 'rose', 'contrast']);
  assert.equal(new Set(THEMES.map((t) => t.id)).size, THEMES.length);
  for (const theme of THEMES) {
    assert.ok(['light', 'dark'].includes(theme.mode), `${theme.id} has an invalid mode`);
    for (const key of ['bg', 'card', 'accent', 'text', 'calendar', 'icon']) {
      assert.match(theme.preview[key], /^#[0-9a-f]{6}$/i, `${theme.id}.${key} must be a hex color`);
    }
  }
});

test('themes: getTheme falls back to the default theme', async () => {
  const { getTheme, DEFAULT_THEME } = await modPromise;
  assert.equal(getTheme('nord').id, 'nord');
  assert.equal(getTheme('does-not-exist').id, DEFAULT_THEME);
  assert.equal(getTheme(undefined).id, DEFAULT_THEME);
});
