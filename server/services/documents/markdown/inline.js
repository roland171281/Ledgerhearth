'use strict';

/** Markdown inline parser: escape helper, links, marks, math, inline code and emphasis. */

const { normalizeDoc, normalizeInline, isSafeUrl, cleanString, newBlockId } = require('../schema');
const { internalLinkFromHref, internalLinkHref } = require('../internal-links');

function escapeInline(value) {
  return String(value || '').replace(/([\\`*_[\]$])/g, '\\$1');
}

function markdownLink(mark) {
  const internalHref = internalLinkHref(mark);
  if (internalHref) return internalHref;
  if (mark.kind === 'asset') {
    if (mark.src) return mark.src;
    if (mark.attachmentId) return `/api/attachments/${encodeURIComponent(mark.attachmentId)}`;
    return '';
  }
  return mark.href || '';
}

function linkMarkFromHref(href) {
  const raw = cleanString(href, 2000).trim();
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
    const inlineTag = s.slice(i).match(/^<(sup|sub|mark)(?:\s+data-text-highlight="([a-z0-9-]+)")?>([\s\S]*?)<\/\1>/i);
    if (inlineTag) {
      flush();
      const type = inlineTag[1].toLowerCase() === 'sup' ? 'superscript' : inlineTag[1].toLowerCase() === 'sub' ? 'subscript' : 'highlight';
      const mark = type === 'highlight' ? { type, color: inlineTag[2] || 'yellow-2' } : { type };
      const inner = parseInlineRuns(inlineTag[3], withMark(baseMarks, mark));
      for (const run of inner) out.push(run);
      i += inlineTag[0].length;
      continue;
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

module.exports = {
  escapeInline, markdownLink, linkMarkFromHref, withMark, pushText,
  pushLinebreak, findClosing, parseInlineRuns, parseInline,
};
