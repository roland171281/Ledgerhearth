// Counts physical JavaScript/CSS lines while excluding parser-identified comment-only lines.
'use strict';

const espree = require('espree');
const postcss = require('postcss');

function parseJavaScriptComments(source) {
  let firstError;
  for (const sourceType of ['module', 'script']) {
    try {
      const ast = espree.parse(source, {
        ecmaVersion: 'latest', sourceType, comment: true, range: true, allowHashBang: true,
      });
      return ast.comments.map((comment) => comment.range);
    } catch (error) {
      if (!firstError) firstError = error;
    }
  }
  throw firstError;
}

function parseCssComments(source) {
  const ranges = [];
  postcss.parse(source).walkComments((comment) => {
    ranges.push([comment.source.start.offset, comment.source.end.offset + 1]);
  });
  return ranges;
}

function countLines(source, commentRanges) {
  const commentMask = new Uint8Array(source.length);
  for (const [start, end] of commentRanges) commentMask.fill(1, start, end);
  const lines = source.split(/\r\n|\n/);
  const countableLines = lines.length - (source.endsWith('\n') ? 1 : 0);
  let offset = 0;
  let count = 0;
  for (let lineIndex = 0; lineIndex < countableLines; lineIndex += 1) {
    const line = lines[lineIndex];
    let containsCode = false;
    for (let column = 0; column < line.length; column += 1) {
      if (!/\s/.test(line[column]) && !commentMask[offset + column]) {
        containsCode = true;
        break;
      }
    }
    if (containsCode || !line.trim()) count += 1;
    offset += line.length;
    if (lineIndex < countableLines - 1) offset += source.startsWith('\r\n', offset) ? 2 : 1;
  }
  return count;
}

/** Count JavaScript code and blank lines, excluding lines wholly covered by comments.
 * @param {string} source JavaScript source text.
 * @returns {number} Count of code and blank physical lines.
 * @throws {TypeError|SyntaxError} If source is not text or cannot be parsed.
 */
function countJavaScriptLines(source) {
  if (typeof source !== 'string') throw new TypeError('source must be a string');
  return countLines(source, parseJavaScriptComments(source));
}

/** Count CSS code and blank lines, excluding lines wholly covered by comments.
 * @param {string} source CSS source text.
 * @returns {number} Count of code and blank physical lines.
 * @throws {TypeError|Error} If source is not text or cannot be parsed.
 */
function countCssLines(source) {
  if (typeof source !== 'string') throw new TypeError('source must be a string');
  return countLines(source, parseCssComments(source));
}

module.exports = { countJavaScriptLines, countCssLines };
