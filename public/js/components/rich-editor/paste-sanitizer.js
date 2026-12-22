'use strict';

/**
 * External HTML paste cleanup: allowlists, sanitizing, structure-only and plain text.
 * Pure DOM helpers; no editor state.
 */

import { INTERNAL_LINK_DEFS, parseInternalLink, setInternalLinkAttributes } from './internal-links.js';

/* ---------- Paste cleanup (external HTML) ----------
   Keep formatting, inline styles, classes and colors; strip backgrounds and
   unknown elements (unwrap their children so text is not lost). */
const PASTE_ALLOWED_TAGS = new Set([
  'p', 'div', 'span', 'br', 'hr',
  'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins', 'sub', 'sup', 'mark',
  'code', 'pre', 'blockquote',
  'ul', 'ol', 'li',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'a', 'img',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col',
  'aside',
]);
const PASTE_DROP_TAGS = new Set([
  'script', 'style', 'noscript', 'template', 'iframe', 'frame', 'frameset',
  'object', 'embed', 'applet', 'svg', 'math', 'canvas', 'video', 'audio',
  'source', 'track', 'link', 'meta', 'title', 'head',
  'form', 'input', 'button', 'select', 'option', 'textarea', 'datalist',
  'output', 'dialog',
]);
const PASTE_ALLOWED_ATTRS = new Set([
  'style', 'class', 'href', 'src', 'alt', 'title', 'width', 'height', 'target',
  'data-math', 'data-tex', 'data-callout', 'rel',
  'data-page-id', 'data-task-id', 'data-project-id', 'data-text-color', 'data-text-highlight',
  'colspan', 'rowspan', 'align', 'scope', 'data-align', 'data-indent', 'data-bg', 'data-width', 'data-row-height',
]);

/** Source TeX for a pasted math node; rendered KaTeX/MathML is never treated as source. */
function pastedMathTex(node) {
  if (node.hasAttribute('data-tex')) return node.getAttribute('data-tex') || '';
  if (node.querySelector && node.querySelector('math, .katex')) return '';
  return node.textContent || '';
}

function isSafePasteUrl(value, attr) {
  const v = String(value || '').replace(/[\u0000-\u001f\s]+/g, '').toLowerCase();
  if (!v) return false;
  if (v.startsWith('javascript:') || v.startsWith('vbscript:') || v.startsWith('file:')) return false;
  if (attr === 'href') return !v.startsWith('data:');
  if (attr === 'src') return !v.startsWith('data:') || v.startsWith('data:image/');
  return true;
}

const PASTE_BG_PROPS = [
  'background', 'background-color', 'background-image', 'background-position',
  'background-position-x', 'background-position-y', 'background-size',
  'background-repeat', 'background-attachment', 'background-origin',
  'background-clip', 'background-blend-mode',
];

function stripPasteBackgrounds(el) {
  for (const prop of [...el.style]) {
    if (/^background($|-)/i.test(prop)) el.style.removeProperty(prop);
  }
  for (const prop of PASTE_BG_PROPS) el.style.removeProperty(prop);
  if (el.getAttribute('style') !== null && !el.style.length) el.removeAttribute('style');
  for (const attr of ['bgcolor', 'background']) {
    if (el.hasAttribute(attr)) el.removeAttribute(attr);
  }
}

function sanitizePastedHtml(html) {
  // DOMParser does not load subresources or execute scripts/handlers.
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  const container = doc.body;
  if (!container) return '';
  const walk = (parent) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === 3) continue;
      if (node.nodeType !== 1) { node.remove(); continue; }
      if (node.hasAttribute('data-math')) {
        const mode = node.getAttribute('data-math') === 'block' ? 'block' : 'inline';
        const tex = pastedMathTex(node);
        if (!tex.trim()) { node.remove(); continue; }
        const canonical = doc.createElement(mode === 'block' ? 'div' : 'span');
        canonical.setAttribute('data-math', mode);
        canonical.setAttribute('data-tex', tex);
        canonical.textContent = tex;
        node.replaceWith(canonical);
        continue;
      }
      const tag = node.tagName.toLowerCase();
      if (PASTE_DROP_TAGS.has(tag)) { node.remove(); continue; }
      const cls = node.getAttribute('class') || '';
      if (/(^|\s)katex(-|\s|$)/.test(cls)) { node.remove(); continue; }
      // Drop our internal mermaid UI artifacts if user pastes from within the editor.
      if (/(^|\s)mermaid-preview(-|\s|$)/.test(cls) || node.hasAttribute('data-mermaid-preview') || node.hasAttribute('data-mermaid-pad')) { node.remove(); continue; }
      // Collapse nested mermaid/code wrappers from rich clipboard content into a plain code block.
      if (tag === 'pre') {
        const innerPre = node.querySelector('pre');
        const mermaidCode = node.querySelector('code.language-mermaid');
        if (innerPre || mermaidCode) {
          const srcNode = mermaidCode || node.querySelector('code') || node;
          let txt = (srcNode.textContent || '').replace(/\u00a0/g, ' ').trim();
          const fenced = /^```(?:mermaid)?[ \t]*\r?\n([\s\S]*?)\r?\n?```[ \t]*$/i.exec(txt);
          if (fenced) txt = fenced[1].trim();
          const code = doc.createElement('code');
          const cls = (srcNode.getAttribute && srcNode.getAttribute('class')) || (node.getAttribute('class')||'');
          if (/language-mermaid/.test(cls) || mermaidCode) code.className = 'language-mermaid';
          else if (cls) code.setAttribute('class', cls);
          code.textContent = txt;
          node.replaceChildren(code);
          for (const attr of [...node.attributes]) {
            if (attr.name.toLowerCase() !== 'class' && attr.name.toLowerCase() !== 'data-mermaid-src') node.removeAttribute(attr.name);
          }
          node.removeAttribute('style');
        }
      }
      if (!PASTE_ALLOWED_TAGS.has(tag)) {
        // Unknown element: keep its (cleaned) children, drop the tag.
        walk(node);
        const frag = doc.createDocumentFragment();
        while (node.firstChild) frag.appendChild(node.firstChild);
        node.replaceWith(frag);
        continue;
      }
      for (const attr of [...node.attributes]) {
        const name = attr.name.toLowerCase();
        if (!PASTE_ALLOWED_ATTRS.has(name) || name.startsWith('on')) {
          node.removeAttribute(attr.name);
          continue;
        }
        if ((name === 'href' || name === 'src') && !isSafePasteUrl(attr.value, name)) {
          node.removeAttribute(attr.name);
          continue;
        }
        if ((name === 'align' || name === 'data-align') &&
            !['left', 'center', 'right', ...(name === 'data-align' ? ['justify'] : [])].includes(String(attr.value).toLowerCase())) {
          node.removeAttribute(attr.name);
        }
      }
      if (tag === 'a') {
        const internal = parseInternalLink(node);
        for (const def of Object.values(INTERNAL_LINK_DEFS)) node.removeAttribute(def.dataAttr);
        if (internal) setInternalLinkAttributes(node, internal);
        else {
          // Invalid internal fragments must not degrade into external navigation.
          if (/^#(?:page|task|project)-/i.test(node.getAttribute('href') || '')) {
            node.removeAttribute('href');
            node.removeAttribute('target');
            node.removeAttribute('rel');
          }
        }
      }
      stripPasteBackgrounds(node);
      walk(node);
    }
  };
  walk(container);
  return container.innerHTML;
}

/* Keep inline structure/marks and links, drop colors, sizes, styles and classes. */
const STRUCTURE_KEEP_TAGS = new Set([
  'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'code', 'a', 'br',
  'p', 'div', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'blockquote', 'pre', 'hr',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
]);
const STRUCTURE_KEEP_ATTRS = new Set(['colspan', 'rowspan', 'align', 'scope', 'data-align', 'data-indent', 'data-bg', 'data-width', 'data-row-height']);

function structureOnly(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const root = doc.body;
  if (!root) return '';
  const walk = (parent) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === 3) continue;
      if (node.nodeType !== 1) { node.remove(); continue; }
      if (node.hasAttribute('data-math')) {
        const mode = node.getAttribute('data-math') === 'block' ? 'block' : 'inline';
        const tex = pastedMathTex(node);
        if (!tex.trim()) { node.remove(); continue; }
        for (const a of [...node.attributes]) {
          if (a.name !== 'data-math' && a.name !== 'data-tex') node.removeAttribute(a.name);
        }
        node.setAttribute('data-math', mode);
        node.setAttribute('data-tex', tex);
        node.textContent = tex;
        continue;
      }
      const tag = node.tagName.toLowerCase();
      if (/(^|\s)katex(-|\s|$)/.test(node.getAttribute('class') || '')) { node.remove(); continue; }
      if (tag === 'colgroup' || tag === 'col') {
        for (const attr of [...node.attributes]) {
          const name = attr.name.toLowerCase();
          if (name !== 'data-width' && name !== 'style') node.removeAttribute(attr.name);
          if (name === 'style') {
            // keep only width
            const m = String(attr.value||'').match(/width\s*:\s*(\d+)px/i);
            if (m) node.setAttribute('style', `width:${m[1]}px`); else node.removeAttribute('style');
          }
        }
        walk(node);
        continue;
      }
      if (!STRUCTURE_KEEP_TAGS.has(tag)) {
        // Preserve semantic callout wrappers.
        if ((tag === 'div' || tag === 'aside') && node.hasAttribute('data-callout')) {
          const kind = String(node.getAttribute('data-callout')||'').toLowerCase();
          if (!['info','warning','decision'].includes(kind)) { node.removeAttribute('data-callout'); }
          for (const a of [...node.attributes]) {
            if (a.name.toLowerCase() !== 'data-callout') node.removeAttribute(a.name);
          }
          walk(node);
          continue;
        }
        walk(node);
        const frag = doc.createDocumentFragment();
        while (node.firstChild) frag.appendChild(node.firstChild);
        node.replaceWith(frag);
        continue;
      }
      for (const attr of [...node.attributes]) {
        const name = attr.name.toLowerCase();
        if (tag === 'a' && (name === 'href' || name === 'target' || name === 'rel')) {
          if (name === 'href' && !isSafePasteUrl(attr.value, 'href')) node.removeAttribute(attr.name);
        } else if ((tag === 'div' || tag === 'aside') && name === 'data-callout') {
          if (!['info','warning','decision'].includes(String(attr.value).toLowerCase())) node.removeAttribute(attr.name);
        } else if ((tag === 'pre' || tag === 'code') && name === 'class') {
          const m = /(?:^|\s)language-([A-Za-z0-9_+#.-]{1,32})(?=\s|$)/.exec(attr.value || '');
          if (m) node.setAttribute('class', 'language-' + m[1]);
          else node.removeAttribute(attr.name);
        } else if (STRUCTURE_KEEP_TAGS.has(tag) && STRUCTURE_KEEP_ATTRS.has(name)) {
          if ((name === 'align' || name === 'data-align') &&
              !['left', 'center', 'right', ...(name === 'data-align' ? ['justify'] : [])].includes(String(attr.value).toLowerCase())) {
            node.removeAttribute(attr.name);
          }
        } else {
          node.removeAttribute(attr.name);
        }
      }
      walk(node);
    }
  };
  walk(root);
  return root.innerHTML;
}

function htmlToPlain(html) {
  const doc = new DOMParser().parseFromString(sanitizePastedHtml(html), 'text/html');
  const root = doc.body;
  if (!root) return '';
  for (const br of [...root.querySelectorAll('br')]) br.replaceWith('\n');
  for (const el of [...root.querySelectorAll('[data-math]')]) {
    const tex = el.getAttribute('data-tex') || el.textContent || '';
    const display = el.getAttribute('data-math') === 'block';
    el.textContent = display ? `$$${tex}$$` : `$${tex}$`;
  }
  for (const el of [...root.querySelectorAll('th, td')]) el.append(' | ');
  for (const el of [...root.querySelectorAll('tr, caption')]) el.append('\n');
  for (const el of [...root.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre')]) {
    el.append('\n');
  }
  return (root.textContent || '')
    .replace(/[ \t]*\|[ \t]*\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

const INLINE_FORMAT_SELECTOR = 'b, strong, i, em, u, s, strike, del, ins, code, a, span, font, sub, sup, mark, small, big';

function unwrapElement(el) {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}

function clearInlineFormatting(root) {
  if (!root || !root.querySelectorAll) return;
  for (const el of [...root.querySelectorAll(INLINE_FORMAT_SELECTOR)]) {
    if (!el.parentNode) continue;
    if (el.getAttribute('contenteditable') === 'false') continue;
    unwrapElement(el);
  }
}

export {
  sanitizePastedHtml, structureOnly, htmlToPlain, clearInlineFormatting,
  INLINE_FORMAT_SELECTOR, unwrapElement,
};
