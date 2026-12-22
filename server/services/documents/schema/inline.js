'use strict';

/** Canonical document schema: inline marks, links and inline normalization. */

const {
  ERROR_CODES, HttpError, uid,
  DOC_VERSION, MAX_BLOCKS, MAX_LIST_DEPTH, MAX_TEXT_LENGTH,
  BLOCK_TYPES, MARK_TYPES, MAX_MATH_TEX, MAX_MATH_BLOCKS,
  MAX_TABLE_ROWS, MAX_TABLE_COLS, MAX_TABLE_CELLS, MAX_TABLE_TEXT,
  TABLE_ALIGNS, CALLOUT_KINDS, TEXT_COLOR_KEYS, ID_RE, LANG_RE, CONTROL_CHARS_RE,
  validationError, cloneJson, isSafeUrl, cleanString, newBlockId, validId,
} = require('./util');
const { normalizeInternalLink } = require('../internal-links');

function normalizeLinkMark(mark) {
  const internal = normalizeInternalLink(mark);
  if (internal !== undefined) return internal;
  const target = mark && typeof mark.target === 'object' && mark.target ? mark.target : {};
  const kindRaw = String(mark.kind || target.kind || 'url').toLowerCase();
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
    if (type === 'textColor') {
      const color = cleanString(raw && typeof raw === 'object' ? raw.color : '', 20).toLowerCase();
      if (!TEXT_COLOR_KEYS.has(color)) continue;
      out.push({ type, color });
      seen.add(type);
      continue;
    }
    if (type === 'highlight') {
      const color = cleanString(raw && typeof raw === 'object' ? raw.color : '', 20).toLowerCase();
      out.push({ type, color: TEXT_COLOR_KEYS.has(color) ? color : 'yellow-2' });
      seen.add(type);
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

module.exports = {
  normalizeLinkMark, normalizeMarks, cleanMathTex, marksKey, normalizeInline,
};
