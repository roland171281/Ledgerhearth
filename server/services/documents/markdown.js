'use strict';

const {
  normalizeDoc,
  normalizeInline,
  isSafeUrl,
  cleanString,
  newBlockId,
} = require('./schema');

/**
 * Small, dependency-free Markdown subset for MCP reads/writes and export.
 *
 * Supported: headings (h1-h3), paragraphs, ordered/unordered/nested lists,
 * checklists, fenced code, blockquotes, horizontal rules, GFM pipe tables,
 * images, inline bold/italic/strike/code/links/underline/linebreaks. Unknown Markdown is kept
 * as plain paragraph text, never rejected. Legacy block anchors are emitted as
 * `<!-- blk_xxx -->` comments and parsed back onto the following block.
 */

function escapeInline(value) {
  return String(value || '').replace(/([\\`*_[\]$])/g, '\\$1');
}

function markdownLink(mark) {
  if (mark.kind === 'page') return `#page-${encodeURIComponent(mark.pageId)}`;
  if (mark.kind === 'asset') {
    if (mark.src) return mark.src;
    if (mark.attachmentId) return `/api/attachments/${encodeURIComponent(mark.attachmentId)}`;
    return '';
  }
  return mark.href || '';
}

function linkMarkFromHref(href) {
  const raw = cleanString(href, 2000).trim();
  if (!raw || !isSafeUrl(raw)) return null;
  if (raw.startsWith('/api/attachments/')) {
    const attachmentId = decodeURIComponent(raw.slice('/api/attachments/'.length).split(/[?#]/)[0] || '');
    const mark = { type: 'link', kind: 'asset', src: raw };
    if (attachmentId) mark.attachmentId = attachmentId;
    return mark;
  }
  if (raw.startsWith('mytodos://page/')) {
    const pageId = decodeURIComponent(raw.slice('mytodos://page/'.length).split(/[?#]/)[0] || '');
    if (pageId) return { type: 'link', kind: 'page', pageId };
  }
  if (raw.startsWith('#page-')) {
    const pageId = decodeURIComponent(raw.slice('#page-'.length).split(/[?#]/)[0] || '');
    if (pageId) return { type: 'link', kind: 'page', pageId };
  }
  if (raw.startsWith('page:')) {
    const pageId = raw.slice('page:'.length).trim();
    if (!pageId) return null;
    return { type: 'link', kind: 'page', pageId };
  }
  return { type: 'link', kind: 'url', href: raw };
}

function withMark(marks, mark) {
  if (!mark) return marks;
  if (marks.some((m) => m.type === mark.type)) return marks;
  return [...marks, mark];
}

/** Adds runs (plain text + marks) into `out`. */
function pushText(out, text, marks) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && !last.type && Array.isArray(last.marks) && JSON.stringify(last.marks) === JSON.stringify(marks)) {
    last.text += text;
  } else {
    out.push({ text, marks });
  }
}

function pushLinebreak(out) {
  const last = out[out.length - 1];
  if (!last || last.type !== 'linebreak') out.push({ type: 'linebreak' });
}

function findClosing(src, token, from) {
  return src.indexOf(token, from);
}

/** Parses inline Markdown into normalized inline runs (still raw; normalized later). */
function parseInlineRuns(src, baseMarks = []) {
  const out = [];
  let buf = '';
  const flush = () => {
    if (buf) { pushText(out, buf, baseMarks); buf = ''; }
  };
  let i = 0;
  const s = String(src || '');
  while (i < s.length) {
    const ch = s[i];
    const two = s.slice(i, i + 2);
    if (two === '\\(') {
      const end = s.indexOf('\\)', i + 2);
      if (end > i + 2) {
        const tex = s.slice(i + 2, end).trim();
        if (tex) {
          flush();
          out.push({ type: 'math', tex });
          i = end + 2;
          continue;
        }
      }
    }
    if (ch === '$' && s[i + 1] !== '$') {
      const nextCh = s[i + 1] || '';
      if (nextCh && !/\s/.test(nextCh)) {
        let j = i + 1;
        let close = -1;
        while (j < s.length) {
          if (s[j] === '\\') { j += 2; continue; }
          if (s[j] === '$') { close = j; break; }
          j++;
        }
        if (close > i + 1) {
          const inner = s.slice(i + 1, close);
          const after = s[close + 1] || '';
          if (inner && !/\s$/.test(inner) && !/[0-9]/.test(after)) {
            flush();
            out.push({ type: 'math', tex: inner.trim() });
            i = close + 1;
            continue;
          }
        }
      }
    }
    if (ch === '\\' && i + 1 < s.length) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (ch === '`') {
      const end = findClosing(s, '`', i + 1);
      if (end > i + 1) {
        flush();
        pushText(out, s.slice(i + 1, end), withMark(baseMarks, { type: 'code' }));
        i = end + 1;
        continue;
      }
    }
    if (two === '**' || two === '__') {
      const end = findClosing(s, two, i + 2);
      if (end > i + 2) {
        flush();
        const inner = parseInlineRuns(s.slice(i + 2, end), withMark(baseMarks, { type: 'bold' }));
        for (const run of inner) out.push(run);
        i = end + 2;
        continue;
      }
    }
    if (two === '~~') {
      const end = findClosing(s, '~~', i + 2);
      if (end > i + 2) {
        flush();
        const inner = parseInlineRuns(s.slice(i + 2, end), withMark(baseMarks, { type: 'strike' }));
        for (const run of inner) out.push(run);
        i = end + 2;
        continue;
      }
    }
    if (ch === '*' || ch === '_') {
      const wordBoundaryOk = ch !== '_' || i === 0 || !/[A-Za-z0-9]/.test(s[i - 1] || '');
      if (wordBoundaryOk) {
        const end = findClosing(s, ch, i + 1);
        if (end > i + 1) {
          const innerRaw = s.slice(i + 1, end);
          const closingOk = ch !== '_' || end + 1 >= s.length || !/[A-Za-z0-9]/.test(s[end + 1] || '');
          if (innerRaw && closingOk) {
            flush();
            const inner = parseInlineRuns(innerRaw, withMark(baseMarks, { type: 'italic' }));
            for (const run of inner) out.push(run);
            i = end + 1;
            continue;
          }
        }
      }
    }
    if (ch === '<' && /^<br\s*\/?>/i.test(s.slice(i))) {
      const br = s.slice(i).match(/^<br\s*\/?>/i)[0];
      flush();
      pushLinebreak(out);
      i += br.length;
      continue;
    }
    if (two === '<u' && s.slice(i, i + 3) === '<u>') {
      const end = s.indexOf('</u>', i + 3);
      if (end > i + 3) {
        flush();
        const inner = parseInlineRuns(s.slice(i + 3, end), withMark(baseMarks, { type: 'underline' }));
        for (const run of inner) out.push(run);
        i = end + 4;
        continue;
      }
    }
    if (ch === '[') {
      const closeText = s.indexOf('](', i + 1);
      if (closeText > i) {
        const closeUrl = s.indexOf(')', closeText + 2);
        if (closeUrl > closeText) {
          const label = s.slice(i + 1, closeText);
          const href = s.slice(closeText + 2, closeUrl).trim();
          const mark = linkMarkFromHref(href);
          if (mark) {
            flush();
            const inner = parseInlineRuns(label, withMark(baseMarks, mark));
            for (const run of inner) out.push(run);
            i = closeUrl + 1;
            continue;
          }
        }
      }
    }
    if (ch === '\n') {
      flush();
      pushLinebreak(out);
      i++;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

function parseInline(src) {
  return normalizeInline(parseInlineRuns(src));
}

function splitListLine(line) {
  const m = String(line).match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
  if (!m) return null;
  const indent = m[1].replace(/\t/g, '  ').length;
  const ordered = /^\d/.test(m[2]);
  return { indent, ordered, text: m[3] };
}

function isChecklistText(text) {
  return /^\[( |x|X)\]\s+/.test(text);
}

function splitTableRow(line) {
  const raw = String(line || '').trim();
  if (!raw || !raw.includes('|')) return null;
  let s = raw;
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) {
    let backslashes = 0;
    for (let k = s.length - 2; k >= 0 && s[k] === '\\'; k--) backslashes++;
    if (backslashes % 2 === 0) s = s.slice(0, -1);
  }
  const cells = [];
  let cur = '';
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === '\\' && s[k + 1] === '|') {
      cur += '|';
      k++;
      continue;
    }
    if (c === '|') {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

function parseTableDelimiter(line) {
  const cells = splitTableRow(line);
  if (!cells || !cells.length) return null;
  const aligns = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    if (cell.startsWith(':') && cell.endsWith(':')) aligns.push('center');
    else if (cell.endsWith(':')) aligns.push('right');
    else if (cell.startsWith(':')) aligns.push('left');
    else aligns.push('');
  }
  return aligns;
}

function isTableStart(lines, i) {
  const head = lines[i];
  if (!head || !head.includes('|')) return false;
  const header = splitTableRow(head);
  if (!header || !header.length) return false;
  const delim = parseTableDelimiter(lines[i + 1] || '');
  return !!(delim && delim.length === header.length);
}

function isBlockStart(lines, i) {
  const line = lines[i];
  if (isTableStart(lines, i)) return true;
  if (/^\s*```/.test(line)) return true;
  if (/^\s*<!--\s*blk_[A-Za-z0-9_-]+\s*-->\s*$/.test(line)) return true;
  if (/^\s*\$\$/.test(line)) return true;
  if (/^\s*\\\[/.test(line)) return true;
  if (/^\s{0,3}#{1,6}\s+/.test(line)) return true;
  if (/^\s{0,3}>\s?/.test(line)) return true;
  if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) return true;
  if (splitListLine(line)) return true;
  if (/^\s*:::(info|warning|decision)\b/.test(line)) return true;
  return false;
}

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
  switch (block.type) {
    case 'paragraph':
      return prefix + renderInlineMd(block.content);
    case 'heading':
      return prefix + '#'.repeat(block.level || 1) + ' ' + renderInlineMd(block.content);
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
  markdownToDoc,
  docToMarkdown,
  parseMarkdown,
  parseInline,
  parseInlineRuns,
};
