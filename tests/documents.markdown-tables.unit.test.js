'use strict';

/** Regression tests for Markdown table row and delimiter parsing. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { splitTableRow, parseTableDelimiter, isTableStart } = require('../server/services/documents/markdown/parse-table');

test('table rows preserve boundaries, empty cells and escaped pipes', () => {
  const cases = [
    ['', null],
    ['no pipe', null],
    ['|', ['']],
    ['||', ['']],
    ['| a | b |', ['a', 'b']],
    ['a | b', ['a', 'b']],
    ['| | x ||', ['', 'x', '']],
    [String.raw`| a\|b | c |`, ['a|b', 'c']],
    [String.raw`| a\\|b | c |`, [String.raw`a\|b`, 'c']],
    [String.raw`| a\|`, ['a|']],
    [String.raw`| a\\|`, [String.raw`a\\`]],
  ];
  for (const [input, expected] of cases) assert.deepEqual(splitTableRow(input), expected, input);
});

test('table delimiters validate every cell and determine alignment', () => {
  const cases = [
    ['| --- | :--- | ---: | :---: |', ['', 'left', 'right', 'center']],
    ['---|---', ['', '']],
    ['| -- | --- |', null],
    ['| --- | bad |', null],
    ['---', null],
    ['|---|:---:|', ['', 'center']],
  ];
  for (const [input, expected] of cases) assert.deepEqual(parseTableDelimiter(input), expected, input);
  assert.equal(isTableStart(['| a | b |', '| --- | :---: |'], 0), true);
  assert.equal(isTableStart(['| a | b |', '| --- |'], 0), false);
});
