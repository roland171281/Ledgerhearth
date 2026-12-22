'use strict';

/** Markdown block parser and AST conversion. */

const { normalizeDoc, normalizeInline, isSafeUrl, cleanString, newBlockId } = require('../schema');
const { parseInlineRuns, parseInline } = require('./inline');
const {
  splitListLine, isChecklistText, splitTableRow, parseTableDelimiter,
  isTableStart, isBlockStart,
} = require('./parse-table');

function parseListMarkdown(lines, start) {
  const entries = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) break;
    const entry = splitListLine(line);
    if (!entry) break;
    entries.push(entry);
    i++;
  }
  if (!entries.length) return { blocks: [], next: start };

  const firstChecked = isChecklistText(entries[0].text);
  if (firstChecked) {
    const blocks = [];
    for (const entry of entries) {
      const m = entry.text.match(/^\[( |x|X)\]\s+(.*)$/);
      if (!m) continue;
      blocks.push({
        type: 'checklist_item',
        checked: m[1].toLowerCase() === 'x',
        content: parseInline(m[2]),
      });
    }
    return { blocks, next: i };
  }

  const blocks = [];
  const stack = []; // { indent, list }
  for (const entry of entries) {
    while (stack.length && entry.indent < stack[stack.length - 1].indent) stack.pop();
    if (!stack.length) {
      const list = { type: 'list', ordered: entry.ordered, items: [] };
      blocks.push(list);
      stack.push({ indent: entry.indent, list });
    } else if (entry.indent > stack[stack.length - 1].indent) {
      const parentList = stack[stack.length - 1].list;
      const parentItem = parentList.items[parentList.items.length - 1];
      if (!parentItem) {
        const list = { type: 'list', ordered: entry.ordered, items: [] };
        blocks.push(list);
        stack.push({ indent: entry.indent, list });
      } else {
        let child = parentItem.children[parentItem.children.length - 1];
        if (!child || child.type !== 'list') {
          child = { type: 'list', ordered: entry.ordered, items: [] };
          parentItem.children.push(child);
        }
        stack.push({ indent: entry.indent, list: child });
      }
    }
    const list = stack[stack.length - 1].list;
    list.items.push({ content: parseInline(entry.text), children: [] });
  }
  return { blocks, next: i };
}

function parseMarkdown(md) {
  const src = String(md === undefined || md === null ? '' : md).replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  const blocks = [];
  let pendingId;
  let i = 0;

  const addBlock = (block) => {
    if (pendingId) {
      block.id = pendingId;
      pendingId = undefined;
    }
    blocks.push(block);
  };

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) { i++; continue; }

    const idMatch = line.match(/^\s*<!--\s*(blk_[A-Za-z0-9_-]{1,80})\s*-->\s*$/);
    if (idMatch) {
      pendingId = idMatch[1];
      i++;
      continue;
    }

    if (/^\s*<!--.*-->\s*$/.test(line)) { i++; continue; }

    const formattedBlock = line.match(/^\s*<(p|h[1-3])((?:\s+data-(?:align|indent)="[^"]*")*)>([\s\S]*)<\/\1>\s*$/i);
    if (formattedBlock) {
      const attrs = Object.fromEntries([...formattedBlock[2].matchAll(/data-(align|indent)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
      const block = { type: formattedBlock[1].toLowerCase() === 'p' ? 'paragraph' : 'heading', content: parseInline(formattedBlock[3]) };
      if (block.type === 'heading') block.level = Number(formattedBlock[1].slice(1));
      if (['left', 'center', 'right', 'justify'].includes(attrs.align)) block.align = attrs.align;
      if (/^[1-8]$/.test(attrs.indent || '')) block.indent = Number(attrs.indent);
      addBlock(block);
      i++;
      continue;
    }

    const fence = line.match(/^\s*```+\s*([A-Za-z0-9_+#.-]*)\s*$/);
    if (fence) {
      const language = fence[1] || '';
      const codeLines = [];
      i++;
      while (i < lines.length && !/^\s*```+\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      addBlock({ type: 'code', language, text: codeLines.join('\n') });
      continue;
    }

    // Display math: $$ ... $$ or \[ ... \] (single- or multi-line).
    {
      const trimmed = line.trim();
      const isDollar = trimmed.startsWith('$$');
      const isBracket = trimmed.startsWith('\\[');
      if (isDollar || isBracket) {
        const openLen = isDollar ? 2 : 2;
        const closeToken = isDollar ? '$$' : '\\]';
        const rest = trimmed.slice(openLen);
        let tex = '';
        let next = i + 1;
        let ok = false;
        const sameLineClose = rest.indexOf(closeToken);
        if (sameLineClose !== -1 && !rest.slice(sameLineClose + closeToken.length).trim()) {
          tex = rest.slice(0, sameLineClose).trim();
          ok = true;
        } else if (sameLineClose === -1) {
          const collected = [];
          if (rest.trim()) collected.push(rest);
          while (next < lines.length) {
            const m = lines[next].match(new RegExp(`^(.*?)${closeToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`));
            if (m) {
              if (m[1].trim()) collected.push(m[1]);
              next++;
              ok = true;
              break;
            }
            collected.push(lines[next]);
            next++;
          }
          tex = collected.join('\n').trim();
        }
        if (ok && tex) {
          addBlock({ type: 'math', display: true, tex });
          i = next;
          continue;
        }
      }
    }

    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    if (heading) {
      addBlock({
        type: 'heading',
        level: Math.max(1, Math.min(3, heading[1].length)),
        content: parseInline(heading[2]),
      });
      i++;
      continue;
    }

    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      addBlock({ type: 'divider' });
      i++;
      continue;
    }

    if (isTableStart(lines, i)) {
      const headerCells = splitTableRow(line) || [];
      const aligns = parseTableDelimiter(lines[i + 1] || '') || [];
      i += 2;
      const rows = [headerCells.map((cell) => ({ content: parseInline(cell) }))];
      while (i < lines.length) {
        const bodyLine = lines[i];
        if (!bodyLine.trim() || !bodyLine.includes('|')) break;
        if (isBlockStart(lines, i) && !isTableStart(lines, i)) break;
        const cells = splitTableRow(bodyLine);
        if (!cells) break;
        rows.push(headerCells.map((_, idx) => ({ content: parseInline(cells[idx] !== undefined ? cells[idx] : '') })));
        i++;
      }
      let caption = '';
      let capIdx = i;
      if (capIdx < lines.length && !lines[capIdx].trim() && capIdx + 1 < lines.length &&
          /^\s*:\s+/.test(lines[capIdx + 1])) {
        capIdx++;
      }
      const cap = capIdx < lines.length ? lines[capIdx].match(/^\s*:\s+(.*)$/) : null;
      if (cap) {
        caption = cap[1].trim();
        i = capIdx + 1;
      }
      const block = { type: 'table', header: true, caption, rows };
      if (aligns.some(Boolean)) block.align = aligns;
      addBlock(block);
      continue;
    }

    if (/^\s{0,3}>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s{0,3}>\s?/, ''));
        i++;
      }
      addBlock({ type: 'quote', content: parseInline(quoteLines.join('\n')) });
      continue;
    }

    const callout = line.match(/^\s*:::(info|warning|decision)\s*$/i);
    if (callout) {
      const kind = callout[1].toLowerCase();
      const inner = [];
      i++;
      while (i < lines.length && !/^\s*:::\s*$/.test(lines[i])) {
        inner.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // closing :::
      addBlock({ type: 'callout', kind, content: parseInline(inner.join('\n').trim()) });
      continue;
    }

    if (splitListLine(line)) {
      const { blocks: listBlocks, next } = parseListMarkdown(lines, i);
      for (const b of listBlocks) addBlock(b);
      i = next;
      continue;
    }

    const image = line.match(/^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$/);
    if (image) {
      const src = image[2].trim();
      let attachmentId = '';
      if (src.startsWith('/api/attachments/')) {
        attachmentId = decodeURIComponent(src.slice('/api/attachments/'.length).split(/[?#]/)[0] || '');
      }
      const block = { type: 'image', src, alt: image[1] || '', title: image[3] || '' };
      if (attachmentId) block.attachmentId = attachmentId;
      addBlock(block);
      i++;
      continue;
    }

    // Paragraph: collect until blank line or next block construct.
    const paraLines = [];
    while (i < lines.length) {
      if (!lines[i].trim()) break;
      if (paraLines.length && isBlockStart(lines, i)) break;
      // Two trailing spaces are Markdown's hard line break, not content.
      paraLines.push(lines[i].replace(/ {2,}$/, ''));
      i++;
    }
    if (paraLines.length) addBlock({ type: 'paragraph', content: parseInline(paraLines.join('\n')) });
  }
  return { version: 1, blocks };
}

function markdownToDoc(md) {
  return normalizeDoc(parseMarkdown(md));
}

module.exports = { parseListMarkdown, parseMarkdown, markdownToDoc };
