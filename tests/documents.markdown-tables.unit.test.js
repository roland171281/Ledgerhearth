'use strict';

/** Regression tests for Markdown table row and delimiter parsing. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { splitTableRow, parseTableDelimiter, isTableStart } = require('../server/services/documents/markdown/parse-table');
const { markdownToDoc } = require('../server/services/documents');
const tableFixture = require('./fixtures/markdown-table-contract');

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

test('shared browser/server table fixture preserves escaped pipes, alignment and caption input', () => {
  assert.deepEqual(splitTableRow(tableFixture.header), tableFixture.expected.headers);
  assert.deepEqual(parseTableDelimiter(tableFixture.delimiter), tableFixture.expected.align);
  assert.deepEqual(splitTableRow(tableFixture.body), tableFixture.expected.body);
  const doc = markdownToDoc([
    tableFixture.header, tableFixture.delimiter, tableFixture.body, tableFixture.captionLine,
  ].join('\n'));
  assert.equal(doc.blocks[0].caption, tableFixture.expected.caption);
  assert.deepEqual(doc.blocks[0].align, tableFixture.expected.align);
});
