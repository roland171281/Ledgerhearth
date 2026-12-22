'use strict';

/** Markdown renderer derived from the canonical document Block-AST. */

const { normalizeDoc, normalizeInline, isSafeUrl, cleanString, newBlockId } = require('../schema');
const { escapeInline, markdownLink } = require('./inline');

/* ---------- doc -> Markdown ---------- */

function inlineTextRuns(runs) {
  return Array.isArray(runs) ? runs : [];
}

function renderInlineMd(runs) {
  const items = inlineTextRuns(runs);
  return items.map((run) => {
    if (run.type === 'linebreak') return '  \n';
    if (run.type === 'math') {
      const tex = String(run.tex || '');
      if (tex && !tex.includes('$') && !/^\s|\s$/.test(tex)) return `$${tex}$`;
      return `\\(${tex}\\)`;
    }
    const marks = Array.isArray(run.marks) ? run.marks : [];
    let inner = escapeInline(run.text || '');
    const has = (type) => marks.find((m) => m && m.type === type);
    if (has('code')) inner = '`' + String(run.text || '').replace(/`/g, '\\`') + '`';
    if (has('underline')) inner = `<u>${inner}</u>`;
    if (has('strike')) inner = `~~${inner}~~`;
    if (has('superscript')) inner = `<sup>${inner}</sup>`;
    if (has('subscript')) inner = `<sub>${inner}</sub>`;
    if (has('highlight')) inner = `<mark data-text-highlight="${has('highlight').color || 'yellow-2'}">${inner}</mark>`;
    if (has('italic')) inner = `*${inner}*`;
    if (has('bold')) inner = `**${inner}**`;
    const link = has('link');
    if (link) {
      const href = markdownLink(link);
      if (href) inner = `[${inner}](${href})`;
    }
    return inner;
  }).join('');
}

function renderListMd(list, indent = 0) {
  const out = [];
  let n = 1;
  for (const item of list.items || []) {
    const marker = list.ordered ? `${n++}. ` : '- ';
    out.push(' '.repeat(indent) + marker + renderInlineMd(item.content));
    for (const child of item.children || []) {
      if (child && child.type === 'list') out.push(renderListMd(child, indent + 2));
    }
  }
  return out.join('\n');
}

function fenceFor(text) {
  let fence = '```';
  while (String(text).includes(fence)) fence += '`';
  return fence;
}

function renderTableCellMd(content) {
  return renderInlineMd(content)
    .replace(/ {2}\n/g, '<br>')
    .replace(/\n/g, ' ')
    .replace(/\|/g, '\\|');
}

function renderTableMd(block) {
  const rows = Array.isArray(block.rows) ? block.rows : [];
  const cols = rows.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);
  if (!cols) return '';
  const align = Array.isArray(block.align) ? block.align : [];
  const renderRow = (row) => '| ' + Array.from({ length: cols }, (_, c) => {
    const cell = Array.isArray(row) ? row[c] : null;
    return renderTableCellMd(cell && cell.content);
  }).join(' | ') + ' |';
  const delimiter = '| ' + Array.from({ length: cols }, (_, c) => {
    if (align[c] === 'center') return ':---:';
    if (align[c] === 'right') return '---:';
    if (align[c] === 'left') return ':---';
    return '---';
  }).join(' | ') + ' |';
  const lines = [renderRow(rows[0]), delimiter];
  for (let r = 1; r < rows.length; r++) lines.push(renderRow(rows[r]));
  if (block.caption) lines.push(`: ${block.caption}`);
  return lines.join('\n');
}

function blockToMarkdown(block, options) {
  const prefix = options.blockIds && block.id ? `<!-- ${block.id} -->\n` : '';
  const layoutAttrs = [block.align ? `data-align="${block.align}"` : '', block.indent ? `data-indent="${block.indent}"` : ''].filter(Boolean).join(' ');
  const layoutHtml = (tag, content) => `<${tag}${layoutAttrs ? ` ${layoutAttrs}` : ''}>${renderInlineMd(content).replace(/ {2}\n/g, '<br>')}</${tag}>`;
  switch (block.type) {
    case 'paragraph':
      return prefix + (layoutAttrs ? layoutHtml('p', block.content) : renderInlineMd(block.content));
    case 'heading':
      return prefix + (layoutAttrs ? layoutHtml(`h${block.level || 1}`, block.content) : '#'.repeat(block.level || 1) + ' ' + renderInlineMd(block.content));
    case 'list':
      return prefix + renderListMd(block, 0);
    case 'checklist_item':
      return prefix + `- [${block.checked ? 'x' : ' '}] ` + renderInlineMd(block.content);
    case 'code': {
      const fence = fenceFor(block.text || '');
      return prefix + `${fence}${block.language || ''}\n${block.text || ''}\n${fence}`;
    }
    case 'quote':
      return prefix + renderInlineMd(block.content).split('\n').map((l) => `> ${l}`).join('\n');
    case 'divider':
      return prefix + '---';
    case 'image': {
      const src = block.src || (block.attachmentId ? `/api/attachments/${encodeURIComponent(block.attachmentId)}` : '');
      if (!src) return prefix + (block.alt || '');
      const title = block.title ? ` "${block.title.replace(/"/g, '\\"')}"` : '';
      return prefix + `![${(block.alt || '').replace(/\]/g, '\\]')}](${src}${title})`;
    }
    case 'math':
      return prefix + `$$\n${block.tex || ''}\n$$`;
    case 'table':
      return prefix + renderTableMd(block);
    case 'callout': {
      const kind = ['info','warning','decision'].includes(block.kind) ? block.kind : 'info';
      return prefix + `:::${kind}\n${renderInlineMd(block.content)}\n:::`;
    }
    case 'unknown': {
      const fence = '```';
      return prefix + `${fence}json\n${JSON.stringify(block.original || {}, null, 2)}\n${fence}`;
    }
    default:
      return '';
  }
}

function docToMarkdown(input, options = {}) {
  const doc = normalizeDoc(input);
  const opts = { blockIds: !!options.blockIds };
  return doc.blocks.map((b) => blockToMarkdown(b, opts)).filter((s) => s.trim()).join('\n\n') + (doc.blocks.length ? '\n' : '');
}

module.exports = {
  inlineTextRuns, renderInlineMd, renderListMd, fenceFor,
  renderTableCellMd, renderTableMd, blockToMarkdown, docToMarkdown,
};
