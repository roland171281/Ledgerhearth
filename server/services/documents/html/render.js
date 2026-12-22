'use strict';

/** Safe HTML renderer for the canonical document Block-AST. */

const { normalizeDoc, isSafeUrl } = require('../schema');
const {
  escapeHtml, attr, hasClass, dataBlockId, cleanHtmlText,
} = require('./util');
const { normalizeInternalLink, internalLinkDef, internalLinkHref } = require('../internal-links');
/* ---------- HTML rendering (derived, always escaped) ---------- */

function renderLinkOpen(mark) {
  const internal = normalizeInternalLink(mark);
  if (internal) {
    const def = internalLinkDef(internal.kind);
    const id = internal[def.idKey];
    return `<a href="${escapeHtml(internalLinkHref(internal))}" ${def.dataAttr}="${escapeHtml(id)}">`;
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

const MARK_ORDER = ['textColor', 'link', 'bold', 'italic', 'underline', 'strike', 'superscript', 'subscript', 'highlight', 'code'];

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
    if (m.type === 'textColor') inner = `<span data-text-color="${escapeHtml(m.color)}">${inner}</span>`;
    else if (m.type === 'bold') inner = `<strong>${inner}</strong>`;
    else if (m.type === 'italic') inner = `<em>${inner}</em>`;
    else if (m.type === 'underline') inner = `<u>${inner}</u>`;
    else if (m.type === 'strike') inner = `<s>${inner}</s>`;
    else if (m.type === 'superscript') inner = `<sup>${inner}</sup>`;
    else if (m.type === 'subscript') inner = `<sub>${inner}</sub>`;
    else if (m.type === 'highlight') inner = `<mark data-text-highlight="${escapeHtml(m.color || 'yellow-2')}">${inner}</mark>`;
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

function renderTextLayoutAttrs(block) {
  const attrs = [];
  if (block.align) attrs.push(`data-align="${escapeHtml(block.align)}"`);
  if (block.indent) attrs.push(`data-indent="${Number(block.indent)}"`);
  return attrs.length ? ` ${attrs.join(' ')}` : '';
}

function renderBlock(block) {
  const idAttr = block.id ? ` data-block-id="${escapeHtml(block.id)}"` : '';
  const layoutAttrs = renderTextLayoutAttrs(block);
  switch (block.type) {
    case 'paragraph':
      return `<p${idAttr}${layoutAttrs}>${renderInline(block.content)}</p>`;
    case 'heading':
      return `<h${block.level || 1}${idAttr}${layoutAttrs}>${renderInline(block.content)}</h${block.level || 1}>`;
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
  renderLinkOpen, MARK_ORDER, renderRun, renderInline,
  renderListItems, renderList, renderImage, renderTable, renderBlock, renderHtml,
};
