'use strict';

/** Canonical document schema: block/list/image normalization and document root. */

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
const {
  TABLE_CELL_BG_HUES, TABLE_CELL_BG_LEGACY, isValidTableCellBg,
  MIN_COL_WIDTH, MAX_COL_WIDTH, MIN_ROW_HEIGHT, MAX_ROW_HEIGHT,
  normalizePx, normalizeTable,
} = require('./tables');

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
      const block = { id, type, content };
      if (type === 'paragraph') applyTextLayout(block, raw);
      out.push(block);
    } else if (type === 'heading') {
      const lv = Number(raw.level);
      const level = Number.isFinite(lv) ? Math.max(1, Math.min(3, Math.trunc(lv))) : 1;
      const content = normalizeInline(raw.content !== undefined ? raw.content : raw.text);
      const block = { id, type, level, content };
      applyTextLayout(block, raw);
      out.push(block);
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

function applyTextLayout(block, raw) {
  const align = String(raw.align || '').toLowerCase();
  if (['left', 'center', 'right', 'justify'].includes(align)) block.align = align;
  const indent = Number(raw.indent);
  if (Number.isInteger(indent) && indent >= 1 && indent <= 8) block.indent = indent;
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
  normalizeImage, normalizeListItem, normalizeListBlock,
  normalizeBlocks, takeId, normalizeDoc, emptyDoc,
};
