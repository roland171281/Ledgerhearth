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

function splitTableRow(line) {
  const raw = String(line || '').trim();
  if (!raw || !raw.includes('|')) return null;
  let s = raw;
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) {
    let backslashes = 0;
    for (let k = s.length - 2; k >= 0 && s[k] === '\\'; k--) backslashes++;
    if (backslashes % 2 === 0) s = s.slice(0, -1);
  }
  const cells = [];
  let cur = '';
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === '\\' && s[k + 1] === '|') {
      cur += '|';
      k++;
      continue;
    }
    if (c === '|') {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

function parseTableDelimiter(line) {
  const cells = splitTableRow(line);
  if (!cells || !cells.length) return null;
  const aligns = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    if (cell.startsWith(':') && cell.endsWith(':')) aligns.push('center');
    else if (cell.endsWith(':')) aligns.push('right');
    else if (cell.startsWith(':')) aligns.push('left');
    else aligns.push('');
  }
  return aligns;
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
