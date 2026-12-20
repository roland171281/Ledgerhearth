'use strict';

const {
  DOC_VERSION,
  MAX_BLOCKS,
  MAX_LIST_DEPTH,
  MAX_TEXT_LENGTH,
  BLOCK_TYPES,
  MARK_TYPES,
  normalizeDoc,
  normalizeInline,
  normalizeMarks,
  emptyDoc,
  isSafeUrl,
  newBlockId,
  validId,
} = require('./schema');
const { htmlToDoc, renderHtml: docToHtml, renderInline, escapeHtml } = require('./html');
const { markdownToDoc, docToMarkdown } = require('./markdown');

/** Plaintext for inline runs (derived view, used by search and MCP text). */
function inlineText(runs) {
  return (Array.isArray(runs) ? runs : []).map((run) => {
    if (run.type === 'linebreak') return '\n';
    if (run.type === 'math') return `$${run.tex || ''}$`;
    return run.text || '';
  }).join('');
}

function listText(list, indent = '') {
  const lines = [];
  let n = 1;
  for (const item of list.items || []) {
    const marker = list.ordered ? `${n++}. ` : '- ';
    lines.push(indent + marker + inlineText(item.content));
    for (const child of item.children || []) {
      if (child && child.type === 'list') lines.push(listText(child, indent + '  '));
    }
  }
  return lines.join('\n');
}

function tableText(block) {
  const lines = [];
  if (block.caption) lines.push(block.caption);
  for (const row of block.rows || []) {
    lines.push((Array.isArray(row) ? row : []).map((cell) => inlineText(cell && cell.content)).join(' | '));
  }
  return lines.join('\n');
}

function blockText(block) {
  switch (block.type) {
    case 'paragraph':
    case 'quote':
    case 'checklist_item':
      return (block.type === 'checklist_item' ? `[${block.checked ? 'x' : ' '}] ` : '') + inlineText(block.content);
    case 'heading':
      return inlineText(block.content);
    case 'list':
      return listText(block);
    case 'code':
      return block.text || '';
    case 'divider':
      return '';
    case 'image':
      return [block.alt, block.title].filter(Boolean).join(' ');
    case 'math':
      return `$$${block.tex || ''}$$`;
    case 'table':
      return tableText(block);
    case 'callout':
      return inlineText(block.content);
    case 'unknown':
      return '';
    default:
      return '';
  }
}

/** Canonical block AST -> plaintext (search/document previews). */
function extractText(input) {
  const doc = normalizeDoc(input);
  const parts = [];
  for (const block of doc.blocks) {
    const text = blockText(block).trim();
    if (text) parts.push(text);
  }
  return parts.join('\n\n');
}

/** Legacy HTML -> plaintext without needing a DOM. */
function htmlToText(html) {
  return extractText(htmlToDoc(html));
}

module.exports = {
  DOC_VERSION,
  MAX_BLOCKS,
  MAX_LIST_DEPTH,
  MAX_TEXT_LENGTH,
  BLOCK_TYPES,
  MARK_TYPES,
  normalizeDoc,
  normalizeInline,
  normalizeMarks,
  emptyDoc,
  isSafeUrl,
  newBlockId,
  validId,
  htmlToDoc,
  docToHtml,
  renderInline,
  escapeHtml,
  markdownToDoc,
  docToMarkdown,
  extractText,
  htmlToText,
};
