'use strict';

/** Canonical document schema: table cell palette and table normalization. */

const {
  ERROR_CODES, HttpError, uid,
  DOC_VERSION, MAX_BLOCKS, MAX_LIST_DEPTH, MAX_TEXT_LENGTH,
  BLOCK_TYPES, MARK_TYPES, MAX_MATH_TEX, MAX_MATH_BLOCKS,
  MAX_TABLE_ROWS, MAX_TABLE_COLS, MAX_TABLE_CELLS, MAX_TABLE_TEXT,
  TABLE_ALIGNS, CALLOUT_KINDS, ID_RE, LANG_RE, CONTROL_CHARS_RE,
  validationError, cloneJson, isSafeUrl, cleanString, newBlockId, validId,
} = require('./util');
const {
  normalizeLinkMark, normalizeMarks, cleanMathTex, marksKey, normalizeInline,
} = require('./inline');

const TABLE_CELL_BG_HUES = new Set(['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink']);
const TABLE_CELL_BG_LEGACY = new Set(['gray', 'yellow', 'green', 'red', 'blue']);
function isValidTableCellBg(value) {
  const v = String(value || '').toLowerCase().trim();
  if (!v) return false;
  if (TABLE_CELL_BG_LEGACY.has(v)) return true;
  const m = /^([a-z]+)-([1-4])$/.exec(v);
  return !!m && TABLE_CELL_BG_HUES.has(m[1]);
}
const MIN_COL_WIDTH = 40;
const MAX_COL_WIDTH = 2000;
const MIN_ROW_HEIGHT = 24;
const MAX_ROW_HEIGHT = 2000;

function normalizePx(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const v = Math.round(n);
  if (v < min || v > max) return 0;
  return v;
}

function normalizeTable(raw) {
  if (!Array.isArray(raw.rows)) return null;
  if (raw.rows.length > MAX_TABLE_ROWS) throw validationError('Tabelle enthält zu viele Zeilen');
  const rows = [];
  let maxCols = 0;
  let totalChars = 0;
  for (const rawRow of raw.rows) {
    const rawCells = Array.isArray(rawRow)
      ? rawRow
      : (rawRow && typeof rawRow === 'object' && Array.isArray(rawRow.cells) ? rawRow.cells : null);
    if (!rawCells) continue;
    if (rawCells.length > MAX_TABLE_COLS) throw validationError('Tabelle enthält zu viele Spalten');
    if (!rawCells.length) continue;
    const cells = rawCells.map((rawCell) => {
      let contentRaw = rawCell;
      let bg = '';
      let align = '';
      if (rawCell && typeof rawCell === 'object' && !Array.isArray(rawCell)) {
        contentRaw = rawCell.content !== undefined ? rawCell.content : (rawCell.text !== undefined ? rawCell.text : []);
        bg = String(rawCell.bg || rawCell.background || '').toLowerCase().trim();
        align = String(rawCell.align || '').toLowerCase().trim();
      }
      const content = normalizeInline(contentRaw);
      for (const part of content) {
        if (part.text) totalChars += part.text.length;
        else if (part.type === 'math') totalChars += part.tex.length;
      }
      const cell = { content };
      if (isValidTableCellBg(bg)) cell.bg = bg;
      if (TABLE_ALIGNS.has(align)) cell.align = align;
      return cell;
    });
    maxCols = Math.max(maxCols, cells.length);
    rows.push(cells);
  }
  if (!rows.length || !maxCols) return null;
  if (rows.length * maxCols > MAX_TABLE_CELLS) throw validationError('Tabelle enthält zu viele Zellen');
  if (totalChars > MAX_TABLE_TEXT) throw validationError('Tabelle enthält zu viel Text');
  for (const row of rows) {
    while (row.length < maxCols) row.push({ content: [] });
  }
  const rawAlign = Array.isArray(raw.align) ? raw.align : (Array.isArray(raw.alignments) ? raw.alignments : []);
  const align = Array.from({ length: maxCols }, (_, i) => {
    const value = String(rawAlign[i] || '').toLowerCase();
    return TABLE_ALIGNS.has(value) ? value : '';
  });
  const rawColWidths = Array.isArray(raw.colWidths) ? raw.colWidths : (Array.isArray(raw.col_widths) ? raw.col_widths : []);
  const colWidths = Array.from({ length: maxCols }, (_, i) => normalizePx(rawColWidths[i], MIN_COL_WIDTH, MAX_COL_WIDTH));
  const rawRowHeights = Array.isArray(raw.rowHeights) ? raw.rowHeights : (Array.isArray(raw.row_heights) ? raw.row_heights : []);
  const rowHeights = Array.from({ length: rows.length }, (_, i) => normalizePx(rawRowHeights[i], MIN_ROW_HEIGHT, MAX_ROW_HEIGHT));
  const out = {
    type: 'table',
    header: raw.header !== false && raw.headerRow !== false,
    caption: cleanString(raw.caption, 1000).replace(/\s+/g, ' ').trim(),
    rows,
  };
  if (align.some(Boolean)) out.align = align;
  if (colWidths.some(Boolean)) out.colWidths = colWidths;
  if (rowHeights.some(Boolean)) out.rowHeights = rowHeights;
  return out;
}

module.exports = {
  TABLE_CELL_BG_HUES, TABLE_CELL_BG_LEGACY, isValidTableCellBg,
  MIN_COL_WIDTH, MAX_COL_WIDTH, MIN_ROW_HEIGHT, MAX_ROW_HEIGHT,
  normalizePx, normalizeTable,
};
