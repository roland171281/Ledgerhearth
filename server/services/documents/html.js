'use strict';

const {
  normalizeDoc,
  normalizeInline,
  isSafeUrl,
  isValidTableCellBg,
  cleanString,
} = require('./schema');

/**
 * Dependency-free legacy HTML adapter and safe HTML renderer for the Block-AST.
 *
 * Only the documented document subset is understood. Unknown formatting is
 * flattened to text rather than executed or emitted unescaped; the parser is
 * intentionally tolerant because legacy pages contain browser-generated HTML.
 */

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
  'meta', 'param', 'source', 'track', 'wbr',
]);
const SKIP_TAGS = new Set([
  'script', 'style', 'noscript', 'template', 'head', 'title', 'iframe',
  'object', 'embed', 'svg', 'math', 'canvas', 'form', 'button', 'select',
  'textarea', 'input', 'meta', 'link',
]);
const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'dt',
  'dd', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p',
  'pre', 'section', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
]);

function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeEntities(value) {
  return String(value || '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, ent) => {
    const e = ent.toLowerCase();
    if (e === 'amp') return '&';
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    if (e === 'nbsp') return '\u00a0';
    if (e.startsWith('#x')) {
      const code = parseInt(e.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    }
    if (e.startsWith('#')) {
      const code = parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    }
    return all;
  });
}

function parseAttrs(raw) {
  const attrs = {};
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(raw))) {
    const name = m[1].toLowerCase();
    const value = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
    attrs[name] = decodeEntities(value);
  }
  return attrs;
}

function tokenizeHtml(html) {
  const src = String(html || '');
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    if (src[i] !== '<') {
      const next = src.indexOf('<', i);
      const end = next === -1 ? src.length : next;
      tokens.push({ type: 'text', text: decodeEntities(src.slice(i, end)) });
      i = end;
      continue;
    }
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      i = end === -1 ? src.length : end + 3;
      continue;
    }
    if (src.startsWith('<![CDATA[', i)) {
      const end = src.indexOf(']]>', i + 9);
      i = end === -1 ? src.length : end + 3;
      continue;
    }
    if (src[i + 1] === '!' || src[i + 1] === '?') {
      const end = src.indexOf('>', i + 2);
      i = end === -1 ? src.length : end + 1;
      continue;
    }
    if (src[i + 1] === '/') {
      const m = src.slice(i + 2).match(/^([a-zA-Z][a-zA-Z0-9:-]*)/);
      if (!m) { i++; continue; }
      const end = src.indexOf('>', i + 2);
      tokens.push({ type: 'end', tag: m[1].toLowerCase() });
      i = end === -1 ? src.length : end + 1;
      continue;
    }
    // Start tag; scan quote-aware to the closing '>'.
    let j = i + 1;
    let quote = '';
    while (j < src.length) {
      const c = src[j];
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === '>') {
        break;
      }
      j++;
    }
    const raw = src.slice(i + 1, j);
    i = j < src.length ? j + 1 : src.length;
    const m = raw.match(/^([a-zA-Z][a-zA-Z0-9:-]*)([\s\S]*)$/);
    if (!m) continue;
    const tag = m[1].toLowerCase();
    let rest = m[2].trim();
    const selfClose = /\/\s*$/.test(rest);
    if (selfClose) rest = rest.replace(/\/\s*$/, '').trim();
    tokens.push({ type: 'start', tag, attrs: parseAttrs(rest), selfClose });
    if ((tag === 'script' || tag === 'style') && !selfClose && !VOID_TAGS.has(tag)) {
      const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
      const closeMatch = closeRe.exec(src.slice(i));
      if (closeMatch) i += closeMatch.index;
      else i = src.length;
    }
  }
  return tokens;
}

function parseHtml(html) {
  const root = { type: 'element', tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  for (const tok of tokenizeHtml(html)) {
    const top = stack[stack.length - 1];
    if (tok.type === 'text') {
      if (tok.text) top.children.push({ type: 'text', text: tok.text });
    } else if (tok.type === 'start') {
      const el = { type: 'element', tag: tok.tag, attrs: tok.attrs, children: [] };
      top.children.push(el);
      if (!VOID_TAGS.has(tok.tag) && !tok.selfClose && tok.tag !== '#root') stack.push(el);
    } else if (tok.type === 'end') {
      for (let j = stack.length - 1; j >= 1; j--) {
        if (stack[j].tag === tok.tag) {
          stack.length = j;
          break;
        }
      }
    }
  }
  return root;
}

function attr(el, name) {
  return el && el.attrs && el.attrs[name] !== undefined ? el.attrs[name] : '';
}
function hasClass(el, name) {
  return String(attr(el, 'class')).split(/\s+/).includes(name);
}
function dataBlockId(el) {
  const id = String(attr(el, 'data-block-id') || '').trim();
  return /^blk_[A-Za-z0-9_-]{1,80}$/.test(id) ? id : undefined;
}

function cleanHtmlText(text) {
  // HTML collapses ASCII whitespace; keep non-breaking spaces intact.
  return String(text || '').replace(/[ \t\r\n]+/g, ' ');
}

function linkMarkForHref(href) {
  const raw = String(href || '').trim();
  if (!raw || !isSafeUrl(raw)) return null;
  if (raw.startsWith('/api/attachments/')) {
    const attachmentId = decodeURIComponent(raw.slice('/api/attachments/'.length).split(/[?#]/)[0] || '');
    const mark = { type: 'link', kind: 'asset', src: raw };
    if (attachmentId) mark.attachmentId = attachmentId;
    return mark;
  }
  if (raw.startsWith('#page-')) {
    const pageId = decodeURIComponent(raw.slice('#page-'.length).split(/[?#]/)[0] || '');
    if (pageId) return { type: 'link', kind: 'page', pageId };
  }
  return { type: 'link', kind: 'url', href: raw };
}

function withMark(marks, mark) {
  if (!mark) return marks;
  if (marks.some((m) => m.type === mark.type)) return marks;
  return [...marks, mark];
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
      if (tag === 'a') {
        const href = attr(node, 'href');
        const mark = linkMarkForHref(href);
        walk(node.children, withMark(currentMarks, mark));
        continue;
      }
      if (tag === 'strong' || tag === 'b') { walk(node.children, withMark(currentMarks, { type: 'bold' })); continue; }
      if (tag === 'em' || tag === 'i') { walk(node.children, withMark(currentMarks, { type: 'italic' })); continue; }
      if (tag === 'u') { walk(node.children, withMark(currentMarks, { type: 'underline' })); continue; }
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
    out.push(...blocksFromInlineSegments(segs, { type: 'heading', level, id: dataBlockId(el) }));
    return;
  }
  if (tag === 'p') {
    const segs = inlineSegments(el.children || []);
    out.push(...blocksFromInlineSegments(segs, { type: 'paragraph', id: dataBlockId(el) }));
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

/* ---------- HTML rendering (derived, always escaped) ---------- */

function renderLinkOpen(mark) {
  if (mark.kind === 'page') {
    return `<a href="#page-${encodeURIComponent(mark.pageId)}" data-page-id="${escapeHtml(mark.pageId)}">`;
  }
  if (mark.kind === 'asset') {
    const href = mark.src || (mark.attachmentId ? `/api/attachments/${encodeURIComponent(mark.attachmentId)}` : '');
    if (!href || !isSafeUrl(href)) return '<a>';
    return `<a href="${escapeHtml(href)}"${mark.attachmentId ? ` data-asset-id="${escapeHtml(mark.attachmentId)}"` : ''}>`;
  }
  const href = mark.href || '';
  if (!isSafeUrl(href)) return '<a>';
  const external = /^https?:\/\//i.test(href);
  return `<a href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>`;
}

const MARK_ORDER = ['link', 'bold', 'italic', 'underline', 'strike', 'code'];

function renderRun(run) {
  if (run.type === 'linebreak') return '<br>';
  if (run.type === 'math') {
    const tex = escapeHtml(run.tex || '');
    return `<span data-math="inline" data-tex="${tex}">${tex}</span>`;
  }
  const text = escapeHtml(run.text || '');
  const marks = Array.isArray(run.marks) ? run.marks.filter((m) => m && m.type) : [];
  if (!marks.length) return text;
  const ordered = MARK_ORDER.map((t) => marks.find((m) => m.type === t)).filter(Boolean);
  let inner = text;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const m = ordered[i];
    if (m.type === 'bold') inner = `<strong>${inner}</strong>`;
    else if (m.type === 'italic') inner = `<em>${inner}</em>`;
    else if (m.type === 'underline') inner = `<u>${inner}</u>`;
    else if (m.type === 'strike') inner = `<s>${inner}</s>`;
    else if (m.type === 'code') inner = `<code>${inner}</code>`;
    else if (m.type === 'link') inner = `${renderLinkOpen(m)}${inner}</a>`;
  }
  return inner;
}

function renderInline(runs) {
  return (Array.isArray(runs) ? runs : []).map(renderRun).join('');
}

function renderListItems(items) {
  return (items || []).map((item) => {
    const idAttr = item.id ? ` data-block-id="${escapeHtml(item.id)}"` : '';
    const children = (item.children || []).map(renderList).join('');
    return `<li${idAttr}>${renderInline(item.content)}${children}</li>`;
  }).join('');
}

function renderList(list) {
  const tag = list.ordered ? 'ol' : 'ul';
  const idAttr = list.id ? ` data-block-id="${escapeHtml(list.id)}"` : '';
  return `<${tag}${idAttr}>${renderListItems(list.items)}</${tag}>`;
}

function renderImage(block) {
  const src = block.src || (block.attachmentId ? `/api/attachments/${encodeURIComponent(block.attachmentId)}` : '');
  if (!src || !isSafeUrl(src)) {
    return block.alt ? `<p data-block-id="${escapeHtml(block.id)}">${escapeHtml(block.alt)}</p>` : '';
  }
  const attrs = [
    `src="${escapeHtml(src)}"`,
    `alt="${escapeHtml(block.alt || '')}"`,
  ];
  if (block.title) attrs.push(`title="${escapeHtml(block.title)}"`);
  if (block.width) attrs.push(`width="${Number(block.width)}"`);
  if (block.attachmentId) attrs.push(`data-attachment-id="${escapeHtml(block.attachmentId)}"`);
  return `<p data-block-id="${escapeHtml(block.id)}"><img ${attrs.join(' ')}></p>`;
}

function renderTable(block) {
  const rows = Array.isArray(block.rows) ? block.rows : [];
  const cols = rows.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);
  if (!cols) return '';
  const idAttr = block.id ? ` data-block-id="${escapeHtml(block.id)}"` : '';
  const align = Array.isArray(block.align) ? block.align : [];
  const colWidths = Array.isArray(block.colWidths) ? block.colWidths : [];
  const rowHeights = Array.isArray(block.rowHeights) ? block.rowHeights : [];
  const cellHtml = (cell, c, tag) => {
    const a = (cell && cell.align) || align[c] || '';
    const bg = cell && cell.bg ? String(cell.bg) : '';
    const attrs = [];
    if (a) attrs.push(` data-align="${escapeHtml(a)}"`);
    if (bg) attrs.push(` data-bg="${escapeHtml(bg)}"`);
    const content = renderInline(cell && cell.content);
    return `<${tag}${attrs.join('')}>${content}</${tag}>`;
  };
  const rowHtml = (row, r, tag) => {
    const cells = [];
    for (let c = 0; c < cols; c++) {
      cells.push(cellHtml(Array.isArray(row) ? row[c] : null, c, tag));
    }
    const rh = Number(rowHeights[r]) || 0;
    return `<tr${rh ? ` data-row-height="${rh}"` : ''}>${cells.join('')}</tr>`;
  };
  const parts = [];
  if (colWidths.some((w) => Number(w) > 0)) {
    const colsHtml = Array.from({ length: cols }, (_, c) => {
      const w = Number(colWidths[c]) || 0;
      return w ? `<col data-width="${w}">` : '<col>';
    }).join('');
    parts.push(`<colgroup>${colsHtml}</colgroup>`);
  }
  if (block.caption) parts.push(`<caption>${escapeHtml(block.caption)}</caption>`);
  if (block.header && rows.length) {
    parts.push(`<thead>${rowHtml(rows[0], 0, 'th')}</thead>`);
    if (rows.length > 1) {
      parts.push(`<tbody>${rows.slice(1).map((row, idx) => rowHtml(row, idx + 1, 'td')).join('')}</tbody>`);
    }
  } else {
    parts.push(`<tbody>${rows.map((row, idx) => rowHtml(row, idx, 'td')).join('')}</tbody>`);
  }
  return `<table${idAttr}>${parts.join('')}</table>`;
}

function renderBlock(block) {
  const idAttr = block.id ? ` data-block-id="${escapeHtml(block.id)}"` : '';
  switch (block.type) {
    case 'paragraph':
      return `<p${idAttr}>${renderInline(block.content)}</p>`;
    case 'heading':
      return `<h${block.level || 1}${idAttr}>${renderInline(block.content)}</h${block.level || 1}>`;
    case 'list':
      return renderList(block);
    case 'checklist_item':
      return `<li class="${block.checked ? 'checked' : 'unchecked'}"${idAttr}>${renderInline(block.content)}</li>`;
    case 'code': {
      const cls = block.language ? ` class="language-${escapeHtml(block.language)}"` : '';
      return `<pre${idAttr}><code${cls}>${escapeHtml(block.text || '')}</code></pre>`;
    }
    case 'quote':
      return `<blockquote${idAttr}>${renderInline(block.content)}</blockquote>`;
    case 'divider':
      return `<hr${idAttr}>`;
    case 'image':
      return renderImage(block);
    case 'math': {
      const tex = escapeHtml(block.tex || '');
      return `<div${idAttr} data-math="block" data-tex="${tex}">${tex}</div>`;
    }
    case 'table':
      return renderTable(block);
    case 'callout': {
      const kind = ['info','warning','decision'].includes(block.kind) ? block.kind : 'info';
      return `<div${idAttr} data-callout="${kind}">${renderInline(block.content)}</div>`;
    }
    case 'unknown':
      return `<pre${idAttr} class="unknown-block">${escapeHtml(JSON.stringify(block.original || {}))}</pre>`;
    default:
      return '';
  }
}

function renderHtml(docOrNormalized) {
  const doc = normalizeDoc(docOrNormalized);
  const parts = [];
  let checklist = [];
  const flushChecklist = () => {
    if (!checklist.length) return;
    parts.push(`<ul class="checklist">${checklist.map(renderBlock).join('')}</ul>`);
    checklist = [];
  };
  for (const block of doc.blocks) {
    if (block.type === 'checklist_item') {
      checklist.push(block);
      continue;
    }
    flushChecklist();
    const html = renderBlock(block);
    if (html) parts.push(html);
  }
  flushChecklist();
  return parts.join('\n');
}

module.exports = {
  htmlToDoc,
  renderHtml,
  renderInline,
  escapeHtml,
  parseHtml,
  tokenizeHtml,
};
