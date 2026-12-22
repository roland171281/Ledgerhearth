'use strict';

/** Canonical document schema: constants, validation errors and shared value helpers. */

const { ERROR_CODES, HttpError } = require('../../../errors');
const { uid } = require('../../../domain');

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
const MARK_TYPES = new Set(['bold', 'italic', 'underline', 'strike', 'code', 'superscript', 'subscript', 'highlight', 'link', 'textColor']);
const MAX_MATH_TEX = 4096;
const MAX_MATH_BLOCKS = 100;
const MAX_TABLE_ROWS = 200;
const MAX_TABLE_COLS = 50;
const MAX_TABLE_CELLS = 2000;
const MAX_TABLE_TEXT = 100000;
const TABLE_ALIGNS = new Set(['left', 'center', 'right']);
const CALLOUT_KINDS = new Set(['info', 'warning', 'decision']);
const TEXT_COLOR_HUES = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'];
const TEXT_COLOR_KEYS = new Set(TEXT_COLOR_HUES.flatMap((hue) => [1, 2, 3, 4].map((tone) => `${hue}-${tone}`)));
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

module.exports = {
  ERROR_CODES, HttpError, uid,
  DOC_VERSION, MAX_BLOCKS, MAX_LIST_DEPTH, MAX_TEXT_LENGTH,
  BLOCK_TYPES, MARK_TYPES, MAX_MATH_TEX, MAX_MATH_BLOCKS,
  MAX_TABLE_ROWS, MAX_TABLE_COLS, MAX_TABLE_CELLS, MAX_TABLE_TEXT,
  TABLE_ALIGNS, CALLOUT_KINDS, TEXT_COLOR_KEYS, ID_RE, LANG_RE, CONTROL_CHARS_RE,
  validationError, cloneJson, isSafeUrl, cleanString, newBlockId, validId,
};
