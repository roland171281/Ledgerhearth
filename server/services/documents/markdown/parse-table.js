'use strict';

/** Markdown block detection helpers: list lines, checklists, table rows and block starts. */

function splitListLine(line) {
  const m = String(line).match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
  if (!m) return null;
  const indent = m[1].replace(/\t/g, '  ').length;
  const ordered = /^\d/.test(m[2]);
  return { indent, ordered, text: m[3] };
}

function isChecklistText(text) {
  return /^\[( |x|X)\]\s+/.test(text);
}

/**
 * Split a Markdown table row into trimmed cells.
 * @param {unknown} line Row text.
 * @returns {string[] | null} Cells, or null when the row has no pipe.
 */
function splitTableRow(line) {
  const text = String(line || '').trim();
  if (!text.includes('|')) return null;
  // An outer closing pipe is structural only after an even run of backslashes.
  const body = text.replace(/^\|/, '').replace(/(?<!\\)(?:\\\\)*\|$/, (end) => end.slice(0, -1));
  return body.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim());
}

/**
 * Parse the alignment markers in a Markdown table delimiter row.
 * @param {unknown} line Delimiter text.
 * @returns {string[] | null} Per-column alignment, or null for an invalid row.
 */
function parseTableDelimiter(line) {
  const markers = splitTableRow(line);
  if (!markers || markers.some((marker) => !/^:?-{3,}:?$/.test(marker))) return null;
  return markers.map((marker) => {
    const left = marker[0] === ':';
    const right = marker[marker.length - 1] === ':';
    return left && right ? 'center' : left ? 'left' : right ? 'right' : '';
  });
}

function isTableStart(lines, i) {
  const head = lines[i];
  if (!head || !head.includes('|')) return false;
  const header = splitTableRow(head);
  if (!header || !header.length) return false;
  const delim = parseTableDelimiter(lines[i + 1] || '');
  return !!(delim && delim.length === header.length);
}

function isBlockStart(lines, i) {
  const line = lines[i];
  if (isTableStart(lines, i)) return true;
  if (/^\s*```/.test(line)) return true;
  if (/^\s*<!--\s*blk_[A-Za-z0-9_-]+\s*-->\s*$/.test(line)) return true;
  if (/^\s*\$\$/.test(line)) return true;
  if (/^\s*\\\[/.test(line)) return true;
  if (/^\s{0,3}#{1,6}\s+/.test(line)) return true;
  if (/^\s{0,3}>\s?/.test(line)) return true;
  if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) return true;
  if (splitListLine(line)) return true;
  if (/^\s*:::(info|warning|decision)\b/.test(line)) return true;
  return false;
}

module.exports = {
  splitListLine, isChecklistText, splitTableRow, parseTableDelimiter,
  isTableStart, isBlockStart,
};
