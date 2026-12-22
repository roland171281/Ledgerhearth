'use strict';

/** Inline HTML parser helpers: marks, links, math atoms, images and inline segments. */

const { normalizeDoc, normalizeInline, isSafeUrl, isValidTableCellBg, cleanString } = require('../schema');
const {
  VOID_TAGS, SKIP_TAGS, BLOCK_TAGS, escapeHtml, decodeEntities,
  parseAttrs, tokenizeHtml, parseHtml, attr, hasClass, dataBlockId, cleanHtmlText,
} = require('./util');
const { internalLinkFromHref } = require('../internal-links');

function linkMarkForHref(href) {
  const raw = String(href || '').trim();
  if (!raw) return null;
  const internal = internalLinkFromHref(raw);
  if (internal !== undefined) return internal;
  if (!isSafeUrl(raw)) return null;
  if (raw.startsWith('/api/attachments/')) {
    const attachmentId = decodeURIComponent(raw.slice('/api/attachments/'.length).split(/[?#]/)[0] || '');
    const mark = { type: 'link', kind: 'asset', src: raw };
    if (attachmentId) mark.attachmentId = attachmentId;
    return mark;
  }
  return { type: 'link', kind: 'url', href: raw };
}

function withMark(marks, mark) {
  if (!mark) return marks;
  if (marks.some((m) => m.type === mark.type)) return marks;
  return [...marks, mark];
}

function withTextColor(marks, color) {
  return [{ type: 'textColor', color }, ...marks.filter((mark) => mark.type !== 'textColor')];
}

/**
 * Collects inline nodes into segments: either a run group or an inline image.
 * Images become separate image blocks in the legacy conversion.
 */
function inlineSegments(nodes, marks = []) {
  const segments = [];
  let runs = [];
  const flushRuns = () => {
    if (runs.length) {
      segments.push({ type: 'runs', runs });
      runs = [];
    }
  };
  const pushRun = (run) => {
    if (!run) return;
    if (run.type === 'linebreak') runs.push({ type: 'linebreak' });
    else if (run.text) runs.push({ text: run.text, marks: run.marks || [] });
  };
  const pushImage = (attrs) => {
    flushRuns();
    segments.push({ type: 'image', attrs });
  };

  function walk(list, currentMarks) {
    for (const node of list || []) {
      if (!node) continue;
      if (node.type === 'text') {
        const t = cleanHtmlText(node.text);
        if (t) pushRun({ text: t, marks: currentMarks });
        continue;
      }
      const tag = node.tag;
      if (SKIP_TAGS.has(tag)) continue;
      if (tag === 'br') { pushRun({ type: 'linebreak' }); continue; }
      if (tag === 'img') { pushImage(node.attrs || {}); continue; }
      if (tag === 'span' && attr(node, 'data-math') === 'inline') {
        const tex = mathTexFromNode(node);
        if (tex && tex.trim()) runs.push({ type: 'math', tex });
        continue;
      }
      if (tag === 'span' && attr(node, 'data-text-color')) {
        walk(node.children, withTextColor(currentMarks, attr(node, 'data-text-color')));
        continue;
      }
      if (tag === 'a') {
        const href = attr(node, 'href');
        const mark = linkMarkForHref(href);
        walk(node.children, withMark(currentMarks, mark));
        continue;
      }
      if (tag === 'strong' || tag === 'b') { walk(node.children, withMark(currentMarks, { type: 'bold' })); continue; }
      if (tag === 'em' || tag === 'i') { walk(node.children, withMark(currentMarks, { type: 'italic' })); continue; }
      if (tag === 'u') { walk(node.children, withMark(currentMarks, { type: 'underline' })); continue; }
      if (tag === 'sup') { walk(node.children, withMark(currentMarks, { type: 'superscript' })); continue; }
      if (tag === 'sub') { walk(node.children, withMark(currentMarks, { type: 'subscript' })); continue; }
      if (tag === 'mark') {
        walk(node.children, withMark(currentMarks, { type: 'highlight', color: attr(node, 'data-text-highlight') || 'yellow-2' }));
        continue;
      }
      if (tag === 's' || tag === 'strike' || tag === 'del' || tag === 'ins') {
        if (tag === 'ins') walk(node.children, withMark(currentMarks, { type: 'underline' }));
        else walk(node.children, withMark(currentMarks, { type: 'strike' }));
        continue;
      }
      if (tag === 'code' || tag === 'kbd' || tag === 'samp') {
        walk(node.children, withMark(currentMarks, { type: 'code' }));
        continue;
      }
      // Generic inline or block-ish wrapper: walk children and keep text.
      if (BLOCK_TAGS.has(tag) && runs.length) pushRun({ type: 'linebreak' });
      walk(node.children, currentMarks);
      if (BLOCK_TAGS.has(tag) && runs.length) pushRun({ type: 'linebreak' });
    }
  }
  walk(nodes, marks);
  flushRuns();
  return segments;
}

function textContent(el) {
  let out = '';
  function walk(node) {
    if (!node) return;
    if (node.type === 'text') { out += node.text; return; }
    if (SKIP_TAGS.has(node.tag)) return;
    if (node.tag === 'br') { out += '\n'; return; }
    for (const ch of node.children || []) walk(ch);
  }
  walk(el);
  return out;
}

function mathTexFromNode(node) {
  const attrs = node && node.attrs ? node.attrs : {};
  if (Object.prototype.hasOwnProperty.call(attrs, 'data-tex')) {
    return String(attrs['data-tex'] || '');
  }
  // No canonical source attribute: never ingest rendered KaTeX/MathML markup.
  const hasRendered = (node.children || []).some((c) => c.type === 'element' && (
    c.tag === 'math' ||
    /(^|\s)katex(\s|$)/.test(attr(c, 'class')) ||
    (c.children || []).some((g) => g.type === 'element' && /(^|\s)katex(\s|$)/.test(attr(g, 'class')))
  ));
  if (hasRendered) return '';
  return textContent(node);
}

function imageBlockFromAttrs(attrs, id) {
  const a = attrs || {};
  const src = String(a.src || '').trim();
  let attachmentId = String(a['data-attachment-id'] || '').trim();
  if (!attachmentId && src.startsWith('/api/attachments/')) {
    attachmentId = decodeURIComponent(src.slice('/api/attachments/'.length).split(/[?#]/)[0] || '');
  }
  const block = {
    type: 'image',
    src: isSafeUrl(src) ? src : '',
    alt: String(a.alt || ''),
    title: String(a.title || ''),
  };
  if (id) block.id = id;
  if (attachmentId) block.attachmentId = attachmentId;
  let width = Number(a.width);
  if (!Number.isFinite(width) || width < 16 || width > 4096) {
    const m = String(a.style || '').match(/(?:^|;)\s*width\s*:\s*(\d+)\s*px/i);
    if (m) width = Number(m[1]);
  }
  if (Number.isFinite(width) && width >= 16 && width <= 4096) block.width = Math.round(width);
  return block;
}

function blocksFromInlineSegments(segments, { type = 'paragraph', level, id } = {}) {
  const out = [];
  let first = true;
  for (const seg of segments) {
    if (seg.type === 'image') {
      const imageBlock = imageBlockFromAttrs(seg.attrs, first && id ? id : undefined);
      out.push(imageBlock);
      first = false;
      continue;
    }
    const content = normalizeInline(seg.runs);
    if (!content.length) continue;
    const block = { type, content };
    if (type === 'heading') block.level = level || 1;
    if (first && id) block.id = id;
    out.push(block);
    first = false;
  }
  return out;
}

module.exports = {
  linkMarkForHref, withMark, withTextColor, inlineSegments, textContent,
  mathTexFromNode, imageBlockFromAttrs, blocksFromInlineSegments,
};
