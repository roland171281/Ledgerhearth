// Exercises the source-aware line-counting prototype without changing architecture limits.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { countJavaScriptLines, countCssLines } = require('../scripts/comment-aware-line-count');

test('JavaScript strings, templates and regex literals stay code while comments are excluded', () => {
  const source = [
    'const label = "/* literal */";',
    '// comment only',
    'const matcher = /\\/\\//;',
    'const template = `/* literal */ ${"// string"}`;',
    '/* block comment',
    ' * still comment',
    ' */',
    'const value = 1; // trailing comment',
  ].join('\n');
  assert.equal(countJavaScriptLines(source), 4);
});

test('JavaScript preserves blank lines and handles CRLF line endings', () => {
  const source = 'const first = 1;\r\n// comment only\r\n\r\nconst second = 2; /* trailing */\r\n';
  assert.equal(countJavaScriptLines(source), 3);
});

test('CSS string values stay code while block-comment-only lines are excluded', () => {
  const source = [
    ':root {',
    '  --literal: "/* value */";',
    '  color: red; /* inline */',
    '}',
    '/* comment only',
    ' * continuation */',
  ].join('\n');
  assert.equal(countCssLines(source), 4);
});

test('CSS comment ranges do not hide adjacent code', () => {
  assert.equal(countCssLines('a{color:red;\n/* c */}\n'), 2);
});

test('Invalid input and invalid source fail clearly', () => {
  assert.throws(() => countJavaScriptLines(null), TypeError);
  assert.throws(() => countJavaScriptLines('const value = ;'), SyntaxError);
  assert.throws(() => countCssLines('a { color: red;'), Error);
});
