'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core', 'font-size.js'), 'utf8');
const modPromise = import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('font sizes: four levels with ascending scales', async () => {
  const { FONT_SIZES } = await modPromise;
  assert.deepEqual(FONT_SIZES.map((s) => s.id), ['small', 'normal', 'large', 'xlarge']);
  assert.deepEqual(FONT_SIZES.map((s) => s.scale), [0.9, 1, 1.12, 1.25]);
});

test('font sizes: getFontSize falls back to normal', async () => {
  const { getFontSize, DEFAULT_FONT_SIZE } = await modPromise;
  assert.equal(getFontSize('large').id, 'large');
  assert.equal(getFontSize('nope').id, DEFAULT_FONT_SIZE);
  assert.equal(getFontSize(undefined).id, DEFAULT_FONT_SIZE);
});
