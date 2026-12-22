'use strict';

/** Block-level HTML parser: lists, tables, block elements and legacy HTML to AST. */

const { normalizeDoc, normalizeInline, isSafeUrl, isValidTableCellBg, cleanString } = require('../schema');
const {
  VOID_TAGS, SKIP_TAGS, BLOCK_TAGS, escapeHtml, decodeEntities,
  parseAttrs, tokenizeHtml, parseHtml, attr, hasClass, dataBlockId, cleanHtmlText,
} = require('./util');
const {
  linkMarkForHref, withMark, inlineSegments, textContent,
  mathTexFromNode, imageBlockFromAttrs, blocksFromInlineSegments,
} = require('./inline');

function parseListElement(el, extras) {
  const ordered = el.tag === 'ol';
  const isChecklist = el.tag === 'ul' && hasClass(el, 'checklist');
  const directItems = (el.children || []).filter((c) => c.type === 'element' && c.tag === 'li');
  if (isChecklist) {
    const blocks = [];
    for (const li of directItems) {
      const inlineNodes = [];
      const nested = [];
      for (const ch of li.children || []) {
        if (ch.type === 'element' && (ch.tag === 'ul' || ch.tag === 'ol')) nested.push(ch);
        else inlineNodes.push(ch);
      }
      const segs = inlineSegments(inlineNodes);
      let runs = [];
      for (const seg of segs) {
        if (seg.type === 'runs') runs = runs.concat(seg.runs);
        else if (seg.type === 'image') extras.push(imageBlockFromAttrs(seg.attrs));
      }
      const content = normalizeInline(runs);
      if (content.length) {
        const id = dataBlockId(li);
        const block = { type: 'checklist_item', checked: hasClass(li, 'checked') || attr(li, 'data-checked') === 'true', content };
        if (id) block.id = id;
        blocks.push(block);
      }
      for (const nestedEl of nested) {
        const nestedBlocks = parseListElement(nestedEl, extras);
        blocks.push(...nestedBlocks);
      }
    }
    return blocks;
  }

  const items = [];
  for (const li of directItems) {
    const inlineNodes = [];
    const nested = [];
    for (const ch of li.children || []) {
      if (ch.type === 'element' && (ch.tag === 'ul' || ch.tag === 'ol')) nested.push(ch);
      else inlineNodes.push(ch);
    }
    const segs = inlineSegments(inlineNodes);
    let runs = [];
    for (const seg of segs) {
      if (seg.type === 'runs') runs = runs.concat(seg.runs);
      else if (seg.type === 'image') extras.push(imageBlockFromAttrs(seg.attrs));
    }
    const item = { content: normalizeInline(runs), children: [] };
    const itemId = dataBlockId(li);
    if (itemId) item.id = itemId;
    for (const nestedEl of nested) {
      const nestedBlocks = parseListElement(nestedEl, extras);
      item.children.push(...nestedBlocks);
    }
    items.push(item);
  }
  const block = { type: 'list', ordered, items };
  const id = dataBlockId(el);
  if (id) block.id = id;
  return [block];
}

function parseCellAlign(cellEl) {
  const raw = String(attr(cellEl, 'align') || attr(cellEl, 'data-align') || '').toLowerCase().trim();
  if (raw === 'left' || raw === 'center' || raw === 'right') return raw;
  const style = String(attr(cellEl, 'style') || '');
  const m = style.match(/(?:^|;)\s*text-align\s*:\s*(left|center|right)/i);
  return m ? m[1].toLowerCase() : '';
}

function parsePx(value) {
  const n = Number(String(value || '').replace(/px$/i, '').trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function parseTextLayout(el) {
  const alignRaw = String(attr(el, 'data-align') || '').toLowerCase().trim();
  const style = String(attr(el, 'style') || '');
  const styleAlign = style.match(/(?:^|;)\s*text-align\s*:\s*(left|center|right|justify)/i);
  const align = ['left', 'center', 'right', 'justify'].includes(alignRaw) ? alignRaw : (styleAlign ? styleAlign[1].toLowerCase() : '');
  const indent = Number(attr(el, 'data-indent'));
  return { ...(align ? { align } : {}), ...(Number.isInteger(indent) && indent >= 1 && indent <= 8 ? { indent } : {}) };
}

function parseTable(el) {
  const rowEls = [];
  for (const ch of el.children || []) {
    if (!ch || ch.type !== 'element') continue;
    if (ch.tag === 'tr') rowEls.push({ el: ch, inHead: false });
    else if (ch.tag === 'thead' || ch.tag === 'tbody' || ch.tag === 'tfoot') {
      for (const tr of ch.children || []) {
        if (tr && tr.type === 'element' && tr.tag === 'tr') {
          rowEls.push({ el: tr, inHead: ch.tag === 'thead' });
        }
      }
    }
  }
  if (!rowEls.length) return [];
  const rows = [];
  const align = [];
  const rowHeights = [];
  let header = false;
  for (let r = 0; r < rowEls.length; r++) {
    const trEntry = rowEls[r];
    const tr = trEntry.el;
    const cellEls = (tr.children || []).filter((c) => c.type === 'element' && (c.tag === 'td' || c.tag === 'th'));
    if (!cellEls.length) continue;
    if (rows.length === 0) {
      header = trEntry.inHead || cellEls.some((c) => c.tag === 'th');
    }
    const cells = cellEls.map((cellEl, c) => {
      const segs = inlineSegments(cellEl.children || []);
      const runs = [];
      for (const seg of segs) {
        if (seg.type === 'runs') runs.push(...seg.runs);
        else if (seg.type === 'image') {
          const alt = String((seg.attrs && seg.attrs.alt) || '').trim();
          if (alt) runs.push({ text: alt, marks: [] });
        }
      }
      const a = parseCellAlign(cellEl);
      if (a && !align[c]) align[c] = a;
      const bgRaw = String(attr(cellEl, 'data-bg') || '').toLowerCase().trim();
      const cell = { content: normalizeInline(runs) };
      if (isValidTableCellBg(bgRaw)) cell.bg = bgRaw;
      const cellAlign = parseCellAlign(cellEl);
      if (cellAlign) cell.align = cellAlign;
      return cell;
    });
    rows.push(cells);
    rowHeights.push(parsePx(attr(tr, 'data-row-height')) || parsePx((String(attr(tr, 'style') || '').match(/height\s*:\s*(\d+)px/i) || [])[1]));
  }
  if (!rows.length) return [];
  let caption = '';
  const captionEl = (el.children || []).find((c) => c.type === 'element' && c.tag === 'caption');
  if (captionEl) caption = cleanHtmlText(textContent(captionEl)).trim();
  // col widths
  const colWidths = [];
  const colgroup = (el.children || []).find((c) => c.type === 'element' && c.tag === 'colgroup');
  if (colgroup) {
    for (const col of (colgroup.children || [])) {
      if (col.type === 'element' && col.tag === 'col') {
        colWidths.push(parsePx(attr(col, 'data-width')) || parsePx((String(attr(col, 'style') || '').match(/width\s*:\s*(\d+)px/i) || [])[1]));
      }
    }
  }
  const block = { type: 'table', header, caption, rows };
  if (align.some(Boolean)) block.align = align;
  if (colWidths.some(Boolean)) block.colWidths = colWidths;
  if (rowHeights.some(Boolean)) block.rowHeights = rowHeights;
  const id = dataBlockId(el);
  if (id) block.id = id;
  return [block];
}

function blocksFromElement(el, out) {
  const tag = el.tag;
  if (SKIP_TAGS.has(tag)) return;
  if (tag === 'hr') { out.push({ type: 'divider', id: dataBlockId(el) }); return; }
  if (tag === 'img') { out.push(imageBlockFromAttrs(el.attrs, dataBlockId(el))); return; }
  if (tag === 'div' && attr(el, 'data-math') === 'block') {
    const tex = mathTexFromNode(el);
    if (tex && tex.trim()) {
      const block = { type: 'math', display: true, tex };
      const id = dataBlockId(el);
      if (id) block.id = id;
      out.push(block);
    }
    return;
  }
  if (/^h[1-6]$/.test(tag)) {
    const level = Math.max(1, Math.min(3, Number(tag.slice(1)) || 1));
    const segs = inlineSegments(el.children || []);
    out.push(...blocksFromInlineSegments(segs, { type: 'heading', level, id: dataBlockId(el) }).map((block) => ({ ...block, ...parseTextLayout(el) })));
    return;
  }
  if (tag === 'p') {
    const segs = inlineSegments(el.children || []);
    out.push(...blocksFromInlineSegments(segs, { type: 'paragraph', id: dataBlockId(el) }).map((block) => ({ ...block, ...parseTextLayout(el) })));
    return;
  }
  if (tag === 'blockquote') {
    const segs = inlineSegments(el.children || []);
    out.push(...blocksFromInlineSegments(segs, { type: 'quote', id: dataBlockId(el) }));
    return;
  }
  if ((tag === 'div' || tag === 'aside') && attr(el, 'data-callout')) {
    const kindRaw = String(attr(el, 'data-callout')).toLowerCase().trim();
    const kind = ['info','warning','decision'].includes(kindRaw) ? kindRaw : 'info';
    const segs = inlineSegments(el.children || []);
    const blocks = blocksFromInlineSegments(segs, { type: 'paragraph' });
    // callout holds inline content; take runs from first paragraph-like segment
    let runs = [];
    for (const seg of segs) {
      if (seg.type === 'runs') runs = runs.concat(seg.runs);
    }
    const block = { type: 'callout', kind, content: normalizeInline(runs) };
    const id = dataBlockId(el); if (id) block.id = id;
    out.push(block);
    // any extra image segments become separate blocks
    for (const seg of segs) { if (seg.type === 'image') out.push(imageBlockFromAttrs(seg.attrs)); }
    return;
  }
  if (tag === 'pre') {
    const codeEl = (el.children || []).find((c) => c.type === 'element' && c.tag === 'code');
    const text = textContent(el).replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
    let language = '';
    const cls = String(attr(codeEl || el, 'class'));
    const m = cls.match(/language-([A-Za-z0-9_+#.-]+)/);
    if (m) language = m[1];
    if (text) out.push({ type: 'code', language, text, id: dataBlockId(el) || (codeEl ? dataBlockId(codeEl) : undefined) });
    return;
  }
  if (tag === 'ul' || tag === 'ol') {
    const extras = [];
    const blocks = parseListElement(el, extras);
    out.push(...blocks, ...extras);
    return;
  }
  if (tag === 'table') {
    out.push(...parseTable(el));
    return;
  }
  // Generic containers (root/div/section/article/figure/...) walk children and
  // keep inline runs grouped into paragraphs.
  const id = dataBlockId(el);
  let buffer = [];
  let idPending = id;
  const flush = () => {
    if (!buffer.length) { return; }
    const segs = inlineSegments(buffer);
    const blocks = blocksFromInlineSegments(segs, { type: 'paragraph', id: idPending });
    if (blocks.length) idPending = undefined;
    out.push(...blocks);
    buffer = [];
  };
  for (const ch of el.children || []) {
    if (ch.type === 'element' && BLOCK_TAGS.has(ch.tag)) {
      flush();
      if (idPending && ch.tag !== 'ul' && ch.tag !== 'ol' && ch.tag !== 'table') {
        if (!dataBlockId(ch)) ch.attrs = { ...(ch.attrs || {}), 'data-block-id': idPending };
        idPending = undefined;
      }
      blocksFromElement(ch, out);
    } else {
      buffer.push(ch);
    }
  }
  flush();
}

function htmlToDoc(html) {
  const src = String(html === undefined || html === null ? '' : html);
  if (!src.trim()) return normalizeDoc({ version: 1, blocks: [] });
  const root = parseHtml(src);
  const blocks = [];
  blocksFromElement(root, blocks);
  // Drop empty legacy paragraphs produced by editor artifacts.
  const cleaned = blocks.filter((b) => {
    if (b.type === 'paragraph' || b.type === 'heading' || b.type === 'quote') {
      return Array.isArray(b.content) && b.content.length > 0;
    }
    return true;
  });
  return normalizeDoc({ version: 1, blocks: cleaned });
}

module.exports = {
  parseListElement, parseCellAlign, parsePx, parseTextLayout, parseTable,
  blocksFromElement, htmlToDoc,
};
