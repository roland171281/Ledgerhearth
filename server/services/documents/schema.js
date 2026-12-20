'use strict';

const { ERROR_CODES, HttpError } = require('../../errors');
const { uid } = require('../../domain');

/**
 * Canonical document format v1 (Block-AST).
 *
 * The AST is the single source of truth for document pages. HTML, Markdown and
 * plain text are derived views; they are never stored as parallel truths.
 */
const DOC_VERSION = 1;
const MAX_BLOCKS = 2000;
const MAX_LIST_DEPTH = 10;
const MAX_TEXT_LENGTH = 200000;

const BLOCK_TYPES = new Set([
  'paragraph', 'heading', 'list', 'checklist_item', 'code', 'quote', 'divider', 'image', 'math', 'table', 'callout', 'unknown',
]);
const MARK_TYPES = new Set(['bold', 'italic', 'underline', 'strike', 'code', 'link']);
const MAX_MATH_TEX = 4096;
const MAX_MATH_BLOCKS = 100;
const MAX_TABLE_ROWS = 200;
const MAX_TABLE_COLS = 50;
const MAX_TABLE_CELLS = 2000;
const MAX_TABLE_TEXT = 100000;
const TABLE_ALIGNS = new Set(['left', 'center', 'right']);
const CALLOUT_KINDS = new Set(['info', 'warning', 'decision']);
const ID_RE = /^blk_[A-Za-z0-9_-]{1,80}$/;
const LANG_RE = /^[A-Za-z0-9_+#.-]{0,32}$/;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function validationError(message) {
  return new HttpError(400, ERROR_CODES.VALIDATION_ERROR, message);
}

function cloneJson(value) {
  try {
    return value === undefined ? null : JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

function isSafeUrl(value, { allowRelative = true } = {}) {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  if (!s) return false;
  if (/^(javascript|data|vbscript|file):/i.test(s)) return false;
  if (/^https?:\/\//i.test(s)) return true;
  if (/^mailto:/i.test(s)) return true;
  if (/^appimg:\/\//i.test(s)) return true;
  if (!allowRelative) return false;
  if (s.startsWith('/') || s.startsWith('#') || s.startsWith('?')) return true;
  // Relative path without a scheme (e.g. "docs/page").
  if (!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(s)) return true;
  return false;
}

function cleanString(value, max = 10000) {
  if (value === undefined || value === null) return '';
  const s = String(value);
  return s.length > max ? s.slice(0, max) : s;
}

function newBlockId() {
  return uid('blk_');
}

function validId(id) {
  return typeof id === 'string' && ID_RE.test(id);
}

function normalizeLinkMark(mark) {
  const target = mark && typeof mark.target === 'object' && mark.target ? mark.target : {};
  const kindRaw = String(mark.kind || target.kind || 'url').toLowerCase();
  if (kindRaw === 'page') {
    const pageId = cleanString(mark.pageId ?? target.pageId ?? mark.id ?? target.id, 200).trim();
    if (!pageId) return null;
    return { type: 'link', kind: 'page', pageId };
  }
  if (kindRaw === 'asset') {
    const attachmentId = cleanString(mark.attachmentId ?? target.attachmentId ?? mark.id ?? target.id, 200).trim();
    const srcRaw = cleanString(mark.src ?? target.src ?? mark.href ?? target.href, 2000).trim();
    const src = srcRaw && isSafeUrl(srcRaw) ? srcRaw : '';
    if (!attachmentId && !src) return null;
    const out = { type: 'link', kind: 'asset' };
    if (attachmentId) out.attachmentId = attachmentId;
    if (src) out.src = src;
    return out;
  }
  if (kindRaw !== 'url') return null;
  const hrefRaw = cleanString(mark.href ?? target.href ?? mark.url ?? target.url, 2000).trim();
  if (!hrefRaw || !isSafeUrl(hrefRaw)) return null;
  return { type: 'link', kind: 'url', href: hrefRaw };
}

function normalizeMarks(rawMarks) {
  const list = Array.isArray(rawMarks) ? rawMarks : [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const type = typeof raw === 'string' ? raw : raw && raw.type;
    if (!MARK_TYPES.has(type) || seen.has(type)) continue;
    if (type === 'link') {
      const link = normalizeLinkMark(raw && typeof raw === 'object' ? raw : {});
      if (!link) continue;
      out.push(link);
      seen.add('link');
      continue;
    }
    out.push({ type });
    seen.add(type);
  }
  return out;
}

function cleanMathTex(value) {
  return cleanString(value, MAX_MATH_TEX).replace(CONTROL_CHARS_RE, '').replace(/\r\n?/g, '\n').trim();
}

function marksKey(marks) {
  return JSON.stringify(marks || []);
}

function normalizeInline(input) {
  let items;
  if (typeof input === 'string') items = [{ text: input }];
  else if (Array.isArray(input)) items = input;
  else items = [];

  const out = [];
  let total = 0;
  const pushText = (text, marks) => {
    if (!text) return;
    const remaining = Math.max(0, MAX_TEXT_LENGTH - total);
    if (!remaining) return;
    const clipped = text.length > remaining ? text.slice(0, remaining) : text;
    total += clipped.length;
    const normMarks = normalizeMarks(marks);
    const last = out[out.length - 1];
    if (last && !last.type && marksKey(last.marks) === marksKey(normMarks)) {
      last.text += clipped;
    } else {
      out.push({ text: clipped, marks: normMarks });
    }
  };
  const pushLinebreak = () => {
    const last = out[out.length - 1];
    if (!last || last.type !== 'linebreak') out.push({ type: 'linebreak' });
  };

  for (const item of items) {
    if (item === null || item === undefined) continue;
    if (typeof item === 'string') {
      pushText(item, []);
      continue;
    }
    if (typeof item !== 'object') continue;
    if (item.type === 'linebreak') {
      pushLinebreak();
      continue;
    }
    if (item.type === 'math') {
      const tex = cleanMathTex(item.tex !== undefined ? item.tex : item.text);
      if (!tex) continue;
      out.push({ type: 'math', tex });
      continue;
    }
    const marks = normalizeMarks(item.marks);
    const text = cleanString(item.text, MAX_TEXT_LENGTH);
    if (!text) continue;
    const parts = text.replace(/\r\n?/g, '\n').split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) pushLinebreak();
      pushText(parts[i], marks);
    }
  }

  // Trim outer whitespace on a paragraph-like inline sequence.
  while (out.length) {
    const first = out[0];
    if (first.type === 'linebreak') { out.shift(); continue; }
    if (first.type === 'math') break;
    first.text = first.text.replace(/^[ \t]+/, '');
    if (!first.text) { out.shift(); continue; }
    break;
  }
  while (out.length) {
    const last = out[out.length - 1];
    if (last.type === 'linebreak') { out.pop(); continue; }
    if (last.type === 'math') break;
    last.text = last.text.replace(/[ \t]+$/, '');
    if (!last.text) { out.pop(); continue; }
    break;
  }
  return out;
}

function normalizeImage(block) {
  const attachmentId = cleanString(block.attachmentId ?? block.attachment_id, 200).trim();
  const srcRaw = cleanString(block.src, 2000).trim();
  let src = srcRaw && isSafeUrl(srcRaw) ? srcRaw : '';
  if (!src && attachmentId) src = `/api/attachments/${encodeURIComponent(attachmentId)}`;
  const out = {
    type: 'image',
    src,
    alt: cleanString(block.alt, 2000),
    title: cleanString(block.title, 2000),
  };
  if (attachmentId) out.attachmentId = attachmentId;
  const width = Number(block.width);
  if (Number.isFinite(width) && width >= 16 && width <= 4096) out.width = Math.round(width);
  return out;
}

function normalizeListItem(raw, state, depth) {
  const item = raw && typeof raw === 'object' ? raw : {};
  const itemId = takeId(item.id, state);
  const content = normalizeInline(item.content !== undefined ? item.content : item.text);
  let children = [];
  if (Array.isArray(item.children) && item.children.length) {
    children = normalizeBlocks(item.children, state, depth + 1, { onlyLists: true });
  } else if (Array.isArray(item.items) && item.items.length) {
    // Accept a mildly different client shape: { items: [{ordered, items}] }.
    if (item.items.every((x) => x && x.type === 'list')) {
      children = normalizeBlocks(item.items, state, depth + 1, { onlyLists: true });
    } else {
      children = [normalizeListBlock({ type: 'list', ordered: false, items: item.items }, state, depth + 1)];
    }
  }
  return { id: itemId, content, children };
}

function normalizeListBlock(raw, state, depth) {
  if (depth > MAX_LIST_DEPTH) throw validationError('Liste ist zu tief verschachtelt');
  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  const items = itemsRaw.map((it) => normalizeListItem(it, state, depth));
  return { type: 'list', ordered: !!raw.ordered, items };
}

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

function normalizeBlocks(blocks, state, depth = 0, { onlyLists = false } = {}) {
  if (!Array.isArray(blocks)) throw validationError('blocks muss eine Liste sein');
  if (blocks.length > MAX_BLOCKS) throw validationError('Dokument enthält zu viele Blöcke');
  if (depth > MAX_LIST_DEPTH + 2) throw validationError('Dokument ist zu tief verschachtelt');

  const out = [];
  for (const raw of blocks) {
    if (!raw || typeof raw !== 'object') continue;
    if (onlyLists) {
      if (raw.type !== 'list') {
        // Preserve unsupported nested child blocks as unknown instead of rejecting.
        out.push({ id: takeId(raw.id, state), type: 'unknown', original: cloneJson(raw) });
        continue;
      }
      out.push({ ...normalizeListBlock(raw, state, depth), id: takeId(raw.id, state) });
      continue;
    }

    const id = takeId(raw.id, state);
    const type = String(raw.type || '');
    if (type === 'paragraph' || type === 'quote') {
      const content = normalizeInline(raw.content !== undefined ? raw.content : raw.text);
      out.push({ id, type, content });
    } else if (type === 'heading') {
      const lv = Number(raw.level);
      const level = Number.isFinite(lv) ? Math.max(1, Math.min(3, Math.trunc(lv))) : 1;
      const content = normalizeInline(raw.content !== undefined ? raw.content : raw.text);
      out.push({ id, type, level, content });
    } else if (type === 'list') {
      out.push({ ...normalizeListBlock(raw, state, depth), id });
    } else if (type === 'checklist_item') {
      const content = normalizeInline(raw.content !== undefined ? raw.content : raw.text);
      out.push({ id, type, checked: !!raw.checked, content });
    } else if (type === 'code') {
      const languageRaw = cleanString(raw.language, 32).trim();
      const language = LANG_RE.test(languageRaw) ? languageRaw : '';
      out.push({ id, type, language, text: cleanString(raw.text ?? raw.content, MAX_TEXT_LENGTH) });
    } else if (type === 'divider') {
      out.push({ id, type });
    } else if (type === 'image') {
      out.push({ id, ...normalizeImage(raw) });
    } else if (type === 'math') {
      const tex = cleanMathTex(raw.tex !== undefined ? raw.tex : (raw.text !== undefined ? raw.text : raw.content));
      if (!tex) continue;
      state.mathBlocks = (state.mathBlocks || 0) + 1;
      if (state.mathBlocks > MAX_MATH_BLOCKS) throw validationError('Dokument enthält zu viele Formeln');
      out.push({ id, type, display: raw.display !== false, tex });
    } else if (type === 'table') {
      const table = normalizeTable(raw);
      if (!table) {
        out.push({ id, type: 'unknown', original: cloneJson(raw) });
      } else {
        out.push({ id, ...table });
      }
    } else if (type === 'callout') {
      const kindRaw = cleanString(raw.kind ?? raw.variant, 32).trim().toLowerCase();
      const kind = CALLOUT_KINDS.has(kindRaw) ? kindRaw : 'info';
      const content = normalizeInline(raw.content !== undefined ? raw.content : raw.text);
      out.push({ id, type, kind, content });
    } else if (type === 'unknown') {
      out.push({ id, type: 'unknown', original: cloneJson(raw.original !== undefined ? raw.original : raw) });
    } else {
      // Unknown future block types degrade safely and keep their original payload.
      out.push({ id, type: 'unknown', original: cloneJson(raw) });
    }
  }
  return out;
}

function takeId(rawId, state) {
  if (validId(rawId) && !state.ids.has(rawId)) {
    state.ids.add(rawId);
    return rawId;
  }
  let id = newBlockId();
  while (state.ids.has(id)) id = newBlockId();
  state.ids.add(id);
  return id;
}

function normalizeDoc(input) {
  if (typeof input === 'string') {
    try {
      input = JSON.parse(input);
    } catch {
      throw validationError('Dokument ist kein gültiges JSON');
    }
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw validationError('Dokument muss ein Objekt sein');
  }
  const versionRaw = input.version === undefined ? DOC_VERSION : Number(input.version);
  if (!Number.isInteger(versionRaw) || versionRaw < 1) {
    throw validationError('Ungültige Dokumentversion');
  }
  if (versionRaw !== DOC_VERSION) {
    throw validationError(`Nicht unterstützte Dokumentversion: ${versionRaw} (unterstützt: ${DOC_VERSION})`);
  }
  if (!Array.isArray(input.blocks)) throw validationError('Dokument braucht eine blocks-Liste');
  const state = { ids: new Set() };
  const blocks = normalizeBlocks(input.blocks, state, 0);
  return { version: DOC_VERSION, blocks };
}

function emptyDoc() {
  return { version: DOC_VERSION, blocks: [] };
}

module.exports = {
  DOC_VERSION,
  MAX_BLOCKS,
  MAX_LIST_DEPTH,
  MAX_TEXT_LENGTH,
  MAX_MATH_TEX,
  MAX_MATH_BLOCKS,
  MAX_TABLE_ROWS,
  MAX_TABLE_COLS,
  MAX_TABLE_CELLS,
  MAX_TABLE_TEXT,
  BLOCK_TYPES,
  MARK_TYPES,
  CALLOUT_KINDS,
  isSafeUrl,
  isValidTableCellBg,
  newBlockId,
  normalizeDoc,
  normalizeInline,
  normalizeMarks,
  emptyDoc,
  cleanString,
  validId,
  cloneJson,
};
