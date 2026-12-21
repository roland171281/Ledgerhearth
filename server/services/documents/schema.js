'use strict';

/** Canonical document format v1 (Block-AST) schema facade. */

const util = require('./schema/util');
const inline = require('./schema/inline');
const tables = require('./schema/tables');
const blocks = require('./schema/blocks');

module.exports = {
  DOC_VERSION: util.DOC_VERSION,
  MAX_BLOCKS: util.MAX_BLOCKS,
  MAX_LIST_DEPTH: util.MAX_LIST_DEPTH,
  MAX_TEXT_LENGTH: util.MAX_TEXT_LENGTH,
  MAX_MATH_TEX: util.MAX_MATH_TEX,
  MAX_MATH_BLOCKS: util.MAX_MATH_BLOCKS,
  MAX_TABLE_ROWS: util.MAX_TABLE_ROWS,
  MAX_TABLE_COLS: util.MAX_TABLE_COLS,
  MAX_TABLE_CELLS: util.MAX_TABLE_CELLS,
  MAX_TABLE_TEXT: util.MAX_TABLE_TEXT,
  BLOCK_TYPES: util.BLOCK_TYPES,
  MARK_TYPES: util.MARK_TYPES,
  CALLOUT_KINDS: util.CALLOUT_KINDS,
  isSafeUrl: util.isSafeUrl,
  isValidTableCellBg: tables.isValidTableCellBg,
  newBlockId: util.newBlockId,
  normalizeDoc: blocks.normalizeDoc,
  normalizeInline: inline.normalizeInline,
  normalizeMarks: inline.normalizeMarks,
  emptyDoc: blocks.emptyDoc,
  cleanString: util.cleanString,
  validId: util.validId,
  cloneJson: util.cloneJson,
};
