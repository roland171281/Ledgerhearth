'use strict';

/** HTML tokenizer/parser utilities and escaping/attribute helpers. */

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

module.exports = {
  VOID_TAGS, SKIP_TAGS, BLOCK_TAGS, escapeHtml, decodeEntities,
  parseAttrs, tokenizeHtml, parseHtml, attr, hasClass, dataBlockId, cleanHtmlText,
};
