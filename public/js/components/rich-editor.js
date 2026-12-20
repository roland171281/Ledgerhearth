'use strict';

import { api } from '../core/api.js';
import { iconSvg } from '../core/icons.js';
import { tr } from '../core/format.js';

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
  'data-math', 'data-tex', 'data-callout',
  'colspan', 'rowspan', 'align', 'scope', 'data-align', 'data-bg', 'data-width', 'data-row-height',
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
  if (v.startsWith('javascript:') || v.startsWith('vbscript:')) return false;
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
      if (/(^|\s)katex(-|\s|$)/.test(node.getAttribute('class') || '')) { node.remove(); continue; }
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
            !['left', 'center', 'right'].includes(String(attr.value).toLowerCase())) {
          node.removeAttribute(attr.name);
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
const STRUCTURE_KEEP_ATTRS = new Set(['colspan', 'rowspan', 'align', 'scope', 'data-align', 'data-bg', 'data-width', 'data-row-height']);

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
              !['left', 'center', 'right'].includes(String(attr.value).toLowerCase())) {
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

/* ---------- Math (KaTeX) view layer ----------
   LaTeX stays the single source of truth (`data-tex` on canonical math nodes in
   the HTML). KaTeX output is rendered into the live DOM and stripped again
   before HTML is serialized, stored or put on the clipboard. */
const MATH_SELECTOR = '[data-math]';
const KATEX_BASE = '/vendor/katex/';
let katexLoadPromise = null;

function loadKatex() {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
  if (window.katex && typeof window.katex.render === 'function') return Promise.resolve(window.katex);
  if (katexLoadPromise) return katexLoadPromise;
  katexLoadPromise = new Promise((resolve, reject) => {
    const cleanup = () => { katexLoadPromise = null; };
    const cssId = 'katex-vendor-css';
    if (!document.getElementById(cssId)) {
      const link = document.createElement('link');
      link.id = cssId;
      link.rel = 'stylesheet';
      link.href = KATEX_BASE + 'katex.min.css';
      document.head.appendChild(link);
    }
    const script = document.createElement('script');
    script.src = KATEX_BASE + 'katex.min.js';
    script.async = true;
    script.onload = () => {
      if (window.katex && typeof window.katex.render === 'function') resolve(window.katex);
      else { cleanup(); reject(new Error('KaTeX not available')); }
    };
    script.onerror = () => { cleanup(); reject(new Error('KaTeX failed to load')); };
    document.head.appendChild(script);
  });
  return katexLoadPromise;
}

function katexOptions(display) {
  return {
    displayMode: !!display,
    throwOnError: true,
    output: 'htmlAndMathml',
    trust: false,
    strict: 'ignore',
    maxExpand: 1000,
    maxSize: 500,
  };
}

function renderMathInto(el, tex, display) {
  const paint = (katex) => {
    if (!el.isConnected) return;
    el.classList.remove('math-empty');
    try {
      katex.render(tex, el, katexOptions(display));
      el.classList.remove('math-error');
      el.removeAttribute('data-math-error');
      el.setAttribute('title', tr('Doppelklick: Formel bearbeiten'));
    } catch (err) {
      el.classList.add('math-error');
      el.classList.remove('math-empty');
      el.textContent = tex;
      const msg = String((err && err.message) || 'Invalid formula');
      el.setAttribute('data-math-error', msg);
      el.setAttribute('title', msg);
    }
  };
  if (window.katex && typeof window.katex.render === 'function') {
    paint(window.katex);
    return;
  }
  el.textContent = tex;
  loadKatex().then(paint).catch(() => {
    if (!el.isConnected) return;
    el.textContent = tex;
    el.classList.remove('math-error', 'math-empty');
  });
}

function hydrateMathNode(el) {
  if (!el || el.nodeType !== 1) return;
  const display = el.getAttribute('data-math') === 'block';
  const tex = el.getAttribute('data-tex') || '';
  el.classList.toggle('math-block', display);
  el.classList.toggle('math-inline', !display);
  el.setAttribute('contenteditable', 'false');
  el.setAttribute('spellcheck', 'false');
  if (!tex.trim()) {
    el.classList.add('math-empty');
    el.classList.remove('math-error');
    el.removeAttribute('data-math-error');
    el.textContent = tr('Formel');
    return;
  }
  renderMathInto(el, tex, display);
}

function hydrateMath(root) {
  if (!root || !root.querySelectorAll) return;
  for (const el of root.querySelectorAll(MATH_SELECTOR)) hydrateMathNode(el);
}

/** Strips rendered KaTeX markup back to the canonical data-tex node. */
function canonicalizeMath(root) {
  if (!root || !root.querySelectorAll) return root;
  for (const el of root.querySelectorAll(MATH_SELECTOR)) {
    const mode = el.getAttribute('data-math') === 'block' ? 'block' : 'inline';
    const tex = el.getAttribute('data-tex') || '';
    for (const a of [...el.attributes]) {
      if (a.name !== 'data-math' && a.name !== 'data-tex') el.removeAttribute(a.name);
    }
    el.setAttribute('data-math', mode);
    el.setAttribute('data-tex', tex);
    el.textContent = tex;
  }
  return root;
}

/** Canonical math fragment for the clipboard (no rendered KaTeX output). */
function canonicalHtmlFragment(fragment) {
  for (const el of fragment.querySelectorAll(MATH_SELECTOR)) {
    const mode = el.getAttribute('data-math') === 'block' ? 'block' : 'inline';
    const tex = el.getAttribute('data-tex') || '';
    for (const a of [...el.attributes]) {
      if (a.name !== 'data-math' && a.name !== 'data-tex') el.removeAttribute(a.name);
    }
    el.setAttribute('data-math', mode);
    el.setAttribute('data-tex', tex);
    el.textContent = tex;
  }
  return fragment;
}

function isMathEl(node) {
  return !!(node && node.nodeType === 1 && node.hasAttribute && node.hasAttribute('data-math'));
}

function mathLength(el) {
  return Math.max(1, String(el.getAttribute('data-tex') || '').length);
}

function subtreeTextLength(node) {
  if (!node) return 0;
  if (node.nodeType === 3) return node.textContent.length;
  if (node.nodeType !== 1) return 0;
  if (isMathEl(node)) return mathLength(node);
  if (node.tagName === 'BR') return 0;
  let n = 0;
  for (const ch of node.childNodes) n += subtreeTextLength(ch);
  return n;
}

/** Character offset of a DOM boundary inside `root`, treating math as atomic. */
function domOffsetAtPoint(root, container, offset) {
  let pos = 0;
  let done = false;
  const walk = (node) => {
    if (done) return;
    if (node === container) {
      if (node.nodeType === 3) {
        pos += Math.max(0, Math.min(offset, node.textContent.length));
      } else {
        const kids = [...(node.childNodes || [])];
        const n = Math.min(offset, kids.length);
        for (let i = 0; i < n; i++) pos += subtreeTextLength(kids[i]);
      }
      done = true;
      return;
    }
    if (node.nodeType === 1) {
      if (isMathEl(node)) return;
      for (const ch of node.childNodes) { walk(ch); if (done) return; }
    }
  };
  walk(root);
  return done ? pos : 0;
}

/** DOM boundary inside `root` for a character offset (math counts as tex length). */
function domPointAtOffset(root, target, preferEnd = false) {
  let pos = 0;
  let result = null;
  const walk = (node) => {
    if (result) return;
    if (node.nodeType === 3) {
      const len = node.textContent.length;
      if (target <= pos + len) { result = { node, offset: Math.max(0, target - pos) }; return; }
      pos += len;
      return;
    }
    if (node.nodeType !== 1) return;
    if (isMathEl(node)) {
      const len = mathLength(node);
      const parent = node.parentNode;
      if (!parent) { result = null; return; }
      const idx = [...parent.childNodes].indexOf(node);
      if (target <= pos) { result = { node: parent, offset: idx }; return; }
      if (target <= pos + len) { result = { node: parent, offset: idx + (preferEnd || target > pos ? 1 : 0) }; return; }
      pos += len;
      return;
    }
    if (node.tagName === 'BR') return;
    for (const ch of node.childNodes) { walk(ch); if (result) return; }
  };
  walk(root);
  return result;
}

/* ---------- Editor (contenteditable) ---------- */
/* Is a screenshot clipboard poll currently running? (prevents double starts) */
let shotPoll = null;

const TABLE_BG_HUES = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'];
const TABLE_BG_TONES = [1, 2, 3, 4];
const CODE_LANGUAGE_VALUES = [
  '', 'bash', 'c', 'cpp', 'csharp', 'css', 'diff', 'dockerfile', 'go', 'html',
  'java', 'javascript', 'json', 'kotlin', 'markdown', 'php', 'powershell',
  'python', 'ruby', 'rust', 'sql', 'toml', 'typescript', 'xml', 'yaml',
];
const CODE_LANGUAGE_NAMES = {
  bash: 'Bash', c: 'C', cpp: 'C++', csharp: 'C#', css: 'CSS', diff: 'Diff',
  dockerfile: 'Dockerfile', go: 'Go', html: 'HTML', java: 'Java',
  javascript: 'JavaScript', json: 'JSON', kotlin: 'Kotlin', markdown: 'Markdown',
  php: 'PHP', powershell: 'PowerShell', python: 'Python', ruby: 'Ruby',
  rust: 'Rust', sql: 'SQL', toml: 'TOML', typescript: 'TypeScript',
  xml: 'XML', yaml: 'YAML',
};
function codeLanguageLabel(value) {
  if (!value) return tr('Klartext');
  return CODE_LANGUAGE_NAMES[value] || value;
}
function codeLanguageClassValue(el) {
  if (!el) return '';
  const cls = el.getAttribute('class') || '';
  const m = /(?:^|\s)language-([A-Za-z0-9_+#.-]{1,32})(?=\s|$)/.exec(cls);
  return m ? m[1] : '';
}
function codeLanguageOf(pre) {
  if (!pre) return '';
  const codeEl = [...pre.children].find((el) => el.tagName === 'CODE') || pre.querySelector('code');
  return codeLanguageClassValue(codeEl) || codeLanguageClassValue(pre);
}
function removeLanguageClass(el) {
  if (!el) return;
  const rest = [...el.classList].filter((c) => !c.startsWith('language-'));
  if (rest.length) el.className = rest.join(' ');
  else el.removeAttribute('class');
}
function setCodeBlockLanguage(pre, value) {
  if (!pre) return;
  const lang = String(value || '').trim();
  const safe = /^[A-Za-z0-9_+#.-]{1,32}$/.test(lang) ? lang : '';
  const codeEl = [...pre.children].find((el) => el.tagName === 'CODE') || pre.querySelector('code');
  removeLanguageClass(pre);
  if (codeEl) removeLanguageClass(codeEl);
  if (safe) (codeEl || pre).classList.add('language-' + safe);
}
function tableBgPaletteHtml() {
  return TABLE_BG_HUES.map((hue) => TABLE_BG_TONES.map((tone) => {
    const key = `${hue}-${tone}`;
    return `<button type="button" class="table-bg-opt" data-table-bg="${key}" aria-label="${tr('Hintergrundfarbe')} ${key}"><span class="table-bg-swatch" data-swatch="${key}"></span></button>`;
  }).join('')).join('');
}

function buildEditor(wrap, getHtml, setHtml, { getProjectId = null, readOnly = false } = {}) {
  wrap.classList.add('rich-editor-root');
  const chevron = `<svg class="chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  wrap.innerHTML = `
    <div class="toolbar editor-toolbar" role="toolbar" aria-label="${tr('Formatierung')}">
      <button type="button" class="tb-btn" data-menu="text" title="${tr('Text & Überschriften')}" aria-haspopup="menu" aria-expanded="false"><span class="tb-label">${tr('Text')}</span>${chevron}</button>
      <button type="button" class="tb-btn" data-menu="list" title="${tr('Aufzählungen')}" aria-haspopup="menu" aria-expanded="false"><span class="tb-label">${tr('Aufzählung')}</span>${chevron}</button>
      <button type="button" class="tb-btn" data-menu="codeblock" title="${tr('Code & Zitat')}" aria-haspopup="menu" aria-expanded="false"><span class="tb-label">${tr('Code / Zitat')}</span>${chevron}</button>
      <button type="button" class="tb-btn" data-menu="insert" title="${tr('Einfügen')}" aria-haspopup="menu" aria-expanded="false"><span class="tb-label">${tr('Einfügen')}</span>${chevron}</button>
      <span class="tb-spacer"></span>
      <button type="button" class="tb-btn only-icon" data-menu="more" title="${tr('Mehr')}" aria-label="${tr('Mehr')}" aria-haspopup="menu" aria-expanded="false">⋯</button>
    </div>
    <div class="editor" contenteditable="true"></div>
    <div class="editor-menu" role="menu" hidden></div>
    <div class="editor-bubble" role="toolbar" aria-label="${tr('Formatierung')}" hidden>
      <button type="button" data-cmd="bold" title="${tr('Fett (Strg+B)')}"><b>B</b></button>
      <button type="button" data-cmd="italic" title="${tr('Kursiv (Strg+I)')}"><i>I</i></button>
      <button type="button" data-cmd="underline" title="${tr('Unterstrichen (Strg+U)')}"><u>U</u></button>
      <button type="button" data-cmd="strikeThrough" title="${tr('Durchgestrichen')}"><s>S</s></button>
      <button type="button" data-cmd="code" class="mono" title="${tr('Inline-Code')}">&lt;/&gt;</button>
      <button type="button" data-cmd="link" class="linkbtn" title="${tr('Link')}">${iconSvg('link')}</button>
      <span class="sep"></span>
      <button type="button" data-cmd="clear" class="clearbtn" title="${tr('Formatierung löschen (Strg+Leertaste)')}">
        <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3.2h7M6.5 3.2v7.2M4.8 10.4h3.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M10.6 9.4l3.2 3.2M13.8 9.4l-3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
      </button>
    </div>
    <div class="paste-bar" hidden>
      <span class="paste-label">${tr('Einfügen')}</span>
      <button type="button" data-paste="rich" title="${tr('Formatierung, Farben und Schriftgrößen übernehmen (Hintergründe werden entfernt)')}">${tr('Mit Formatierung')}</button>
      <button type="button" data-paste="structure" title="${tr('Fett, Kursiv, Links und Struktur behalten, Farben und Größen entfernen')}">${tr('Ohne Farben')}</button>
      <button type="button" data-paste="text" title="${tr('Nur der reine Text')}">${tr('Nur Text')}</button>
      <button type="button" class="paste-close" data-paste-close title="${tr('Schließen')}" aria-label="${tr('Schließen')}">×</button>
    </div>
    <div class="table-bar" hidden>
      <span class="table-label">${tr('Tabelle')}</span>
      <button type="button" data-table-action="row-add" title="${tr('Zeile hinzufügen')}">${tr('Zeile hinzufügen')}</button>
      <button type="button" data-table-action="col-add" title="${tr('Spalte hinzufügen')}">${tr('Spalte hinzufügen')}</button>
      <button type="button" data-table-action="row-del" title="${tr('Zeile löschen')}">${tr('Zeile löschen')}</button>
      <button type="button" data-table-action="col-del" title="${tr('Spalte löschen')}">${tr('Spalte löschen')}</button>
      <span class="table-bar-sep"></span>
      <span class="table-bg-wrap">
        <button type="button" class="table-bg-btn" data-table-action="bg-menu" aria-haspopup="true" aria-expanded="false" title="${tr('Hintergrundfarbe')}">${tr('Hintergrund')} ▾</button>
        <div class="table-bg-menu" hidden>
          <button type="button" class="table-bg-opt table-bg-none" data-table-bg="" aria-label="${tr('Keine')}"><span class="table-bg-swatch none"></span></button>
          <div class="table-bg-grid">${tableBgPaletteHtml()}</div>
        </div>
      </span>
      <span class="table-bar-sep"></span>
      <button type="button" data-table-action="table-del" title="${tr('Tabelle löschen')}" class="danger">${tr('Tabelle löschen')}</button>
    </div>
    <div class="code-bar" hidden>
      <span class="code-label">${tr('Sprache')}</span>
      <button type="button" class="code-lang-btn" aria-haspopup="menu" aria-expanded="false" title="${tr('Sprache des Code-Blocks')}">
        <span class="code-lang-value">${tr('Klartext')}</span>${chevron}
      </button>
      <div class="code-lang-menu" role="menu" hidden></div>
    </div>
    <div class="table-picker" hidden>
      <div class="table-picker-label">0 × 0</div>
      <div class="table-picker-grid"></div>
    </div>
    <input type="file" accept="image/*" style="display:none" />
  `;
  const ed = wrap.querySelector('.editor');
  const toolbarEl = wrap.querySelector('.toolbar');
  const menuEl = wrap.querySelector('.editor-menu');
  const bubbleEl = wrap.querySelector('.editor-bubble');
  const pasteBarEl = wrap.querySelector('.paste-bar');
  const tableBarEl = wrap.querySelector('.table-bar');
  const codeBarEl = wrap.querySelector('.code-bar');
  const codeLangMenuEl = wrap.querySelector('.code-lang-menu');
  const tablePickerEl = wrap.querySelector('.table-picker');
  const ensurePositioned = () => {
    if (getComputedStyle(wrap).position === 'static') wrap.style.position = 'relative';
  };
  const EMPTY_HTML = '<p><br></p>';
  const canonicalHtml = () => {
    const clone = ed.cloneNode(true);
    canonicalizeMath(clone);
    return clone.innerHTML;
  };
  const currentHtml = () => {
    const html = canonicalHtml();
    return /^(?:<p><br\s*\/?>|<p><\/p>|<br\s*\/?>)$/i.test(html.trim()) ? '' : html;
  };
  ed.innerHTML = getHtml() || EMPTY_HTML;
  hydrateMath(ed);
  applyAllTableSizing();
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch {}
  // Keep a width attribute as a fallback for browsers that drop inline styles
  // when an image is moved inside the contenteditable.
  const applyWidthFallback = () => {
    for (const img of ed.querySelectorAll('img')) {
      const w = img.style.width;
      if (/^\d+px$/.test(w)) img.setAttribute('width', String(parseInt(w, 10)));
    }
  };
  applyWidthFallback();
  if (readOnly) {
    ed.contentEditable = 'false';
    if (toolbarEl) toolbarEl.hidden = true;
    const file = wrap.querySelector('input[type=file]');
    if (file) file.hidden = true;
  }

  // Image size: click an image -> selection frame + handle in the bottom right, drag dynamically;
  // Frame/handle are floating overlays (they do not pollute the note HTML); width (px) stays in the HTML.
  // Pixel width keeps the image stable when the editor changes width (notes maximize/minimize).
  let imgHandle = null, imgFrame = null, imgCur = null, imgDrag = null, imgLayer = null;
  let moveCandidate = null, moveGhost = null; // custom image move (no native image drag)
  let clipboardImage = null; // width/dimensions of the image copied with Ctrl+C/X
  const hideImgHandle = () => {
    if (imgLayer) { imgLayer.remove(); imgLayer = null; }
    imgHandle = null;
    imgFrame = null;
    imgCur = null;
  };
  const positionImgHandle = () => {
    if (!imgHandle || !imgLayer || !imgCur || !imgCur.isConnected) return;
    // The layer covers only the visible editor viewport. Clipping the frame and
    // handle here keeps them inside the input area even for oversized images.
    const er = ed.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    imgLayer.style.left = (er.left - wr.left) + 'px';
    imgLayer.style.top = (er.top - wr.top) + 'px';
    imgLayer.style.width = er.width + 'px';
    imgLayer.style.height = er.height + 'px';
    const lr = imgLayer.getBoundingClientRect(), ir = imgCur.getBoundingClientRect();
    // Keep the handle fully inside the visible editor area (the layer clips
    // the frame, but the handle must stay reachable).
    const hs = 14;
    const hx = Math.max(0, Math.min(er.width - hs, ir.right - lr.left - hs - 2));
    const hy = Math.max(0, Math.min(er.height - hs, ir.bottom - lr.top - hs - 2));
    imgHandle.style.left = hx + 'px';
    imgHandle.style.top = hy + 'px';
    imgFrame.style.left = (ir.left - lr.left - 3) + 'px';
    imgFrame.style.top = (ir.top - lr.top - 3) + 'px';
    imgFrame.style.width = (ir.width + 4) + 'px';
    imgFrame.style.height = (ir.height + 4) + 'px';
  };
  const selectImg = (img) => {
    if (getComputedStyle(wrap).position === 'static') wrap.style.position = 'relative';
    imgCur = img;
    if (!imgHandle) {
      imgLayer = document.createElement('div');
      imgLayer.className = 'img-frame-layer';
      wrap.appendChild(imgLayer);
      imgFrame = document.createElement('div');
      imgFrame.className = 'img-frame';
      imgLayer.appendChild(imgFrame);
      imgHandle = document.createElement('div');
      imgHandle.className = 'img-handle';
      imgHandle.title = tr('Ziehen zum Ändern der Bildgröße');
      imgHandle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!imgCur || !imgCur.isConnected) return;
        ensureHistoryBase();
        const ir = imgCur.getBoundingClientRect();
        imgDrag = { startX: e.clientX, startW: ir.width, maxW: ed.getBoundingClientRect().width };
        document.body.style.cursor = 'nwse-resize';
      });
      imgLayer.appendChild(imgHandle);
    }
    positionImgHandle();
  };
  const cancelImageMove = () => {
    if (moveGhost) { moveGhost.remove(); moveGhost = null; }
    if (moveCandidate?.img) moveCandidate.img.style.opacity = '';
    moveCandidate = null;
  };

  const beginImageMove = (e) => {
    if (!moveCandidate || moveCandidate.started) return;
    if (Math.hypot(e.clientX - moveCandidate.startX, e.clientY - moveCandidate.startY) < 6) return;
    const img = moveCandidate.img;
    const ir = img.getBoundingClientRect();
    moveCandidate.started = true;
    moveCandidate.html = img.outerHTML;
    moveCandidate.offsetX = moveCandidate.startX - ir.left;
    moveCandidate.offsetY = moveCandidate.startY - ir.top;
    moveGhost = img.cloneNode(true);
    moveGhost.removeAttribute('id');
    moveGhost.style.cssText = `position:fixed;left:${ir.left}px;top:${ir.top}px;width:${ir.width}px;height:auto;max-width:none;margin:0;opacity:.72;pointer-events:none;z-index:10000;`;
    document.body.appendChild(moveGhost);
    img.style.opacity = '.35';
    hideImgHandle();
  };

  const finishImageMove = (e) => {
    if (!moveCandidate) return;
    const candidate = moveCandidate;
    moveCandidate = null;
    if (moveGhost) { moveGhost.remove(); moveGhost = null; }
    if (!candidate.started) return;
    candidate.img.style.opacity = '';
    const range = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
    if (!range || !ed.contains(range.startContainer)) return;
    ensureHistoryBase();
    const inserted = insertHtmlAtPoint(candidate.html, e.clientX, e.clientY);
    if (candidate.img.isConnected) candidate.img.remove();
    setHtml(currentHtml());
    commitHistory();
    if (inserted && inserted.nodeType === 1 && inserted.tagName === 'IMG') selectImg(inserted);
  };

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => positionImgHandle());
    ro.observe(ed);
    ro.observe(wrap);
  }

  document.addEventListener('mousemove', (e) => {
    if (imgDrag) {
      if (!imgCur || !imgCur.isConnected) return;
      const px = Math.min(imgDrag.maxW, Math.max(24, Math.round(imgDrag.startW + e.clientX - imgDrag.startX)));
      imgCur.style.width = px + 'px';
      imgCur.setAttribute('width', String(px)); // fallback if a browser drops inline styles while moving
      positionImgHandle();
      return;
    }
    if (!moveCandidate) return;
    if (!moveCandidate.started) beginImageMove(e);
    if (!moveCandidate.started || !moveGhost) return;
    moveGhost.style.left = (e.clientX - moveCandidate.offsetX) + 'px';
    moveGhost.style.top = (e.clientY - moveCandidate.offsetY) + 'px';
    const er = ed.getBoundingClientRect();
    if (e.clientY > er.bottom - 24) ed.scrollTop += 12;
    else if (e.clientY < er.top + 24) ed.scrollTop -= 12;
  });
  document.addEventListener('mouseup', (e) => {
    if (imgDrag) {
      imgDrag = null;
      document.body.style.cursor = '';
      setHtml(currentHtml()); // Breite persistent speichern
      commitHistory();
      return;
    }
    finishImageMove(e);
  });
  window.addEventListener('blur', cancelImageMove);
  wrap.addEventListener('scroll', positionImgHandle, true);
  ed.addEventListener('click', (e) => {
    const m = e.target.closest && e.target.closest(MATH_SELECTOR);
    if (m && ed.contains(m)) {
      e.preventDefault();
      hideImgHandle();
      if (mathPopTarget === m) {
        const inp = wrap.querySelector('.math-pop .math-input');
        if (inp) inp.focus({ preventScroll: true });
      } else {
        saveSel();
        openMathBar(m);
      }
      return;
    }
    const img = e.target.closest && e.target.closest('img');
    if (img && ed.contains(img)) selectImg(img); else hideImgHandle();
  });
  ed.addEventListener('dblclick', (e) => {
    const m = e.target.closest && e.target.closest(MATH_SELECTOR);
    if (m && ed.contains(m)) {
      e.preventDefault();
      hideImgHandle();
      if (mathPopTarget !== m) { saveSel(); openMathBar(m); }
      const inp = wrap.querySelector('.math-pop .math-input');
      if (inp) { inp.focus({ preventScroll: true }); inp.select(); }
      return;
    }
    const img = e.target.closest && e.target.closest('img');
    if (img && ed.contains(img)) {
      e.preventDefault();
      hideImgHandle();
      openAltBar(img);
    }
  });
  ed.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const img = e.target.closest && e.target.closest('img');
    if (!img || !ed.contains(img)) return;
    // Disable native image drag entirely. It re-inserts clones (often after a
    // delay and without the width); the pointer-based move below is predictable.
    e.preventDefault();
    ed.focus();
    selectImg(img);
    const ir = img.getBoundingClientRect();
    moveCandidate = {
      img,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - ir.left,
      offsetY: e.clientY - ir.top,
      started: false,
      html: img.outerHTML,
    };
  });
  // Remove the frame/handle as soon as the selected image disappears from the editor
  // (e.g. Backspace/Delete, content swap via setHtml)
  const repositionImgHandleSoon = () => {
    if (!imgCur) return;
    requestAnimationFrame(() => positionImgHandle());
  };
  ed.addEventListener('input', repositionImgHandleSoon);
  ed.addEventListener('keyup', repositionImgHandleSoon);
  new MutationObserver(() => {
    if (!imgCur) return;
    if (!imgCur.isConnected) { hideImgHandle(); return; }
    positionImgHandle();
  }).observe(ed, { childList: true, subtree: true });
  // Delete the selected image with Delete/Backspace (Esc clears the selection)
  ed.addEventListener('keydown', (e) => {
    if (!imgCur) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C' || e.key === 'x' || e.key === 'X')) {
      e.preventDefault();
      const img = imgCur;
      const cut = e.key === 'x' || e.key === 'X';
      clipboardImage = {
        width: img.style.width || (img.getAttribute('width') ? img.getAttribute('width') + 'px' : ''),
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
      };
      ed.focus();
      const range = document.createRange();
      range.selectNode(img);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      if (cut) ensureHistoryBase();
      const ok = document.execCommand(cut ? 'cut' : 'copy');
      if (cut) {
        if (!ok && img.isConnected) img.remove();
        hideImgHandle();
        setHtml(currentHtml());
        commitHistory();
      } else if (img.isConnected) {
        // Leave the caret after the copied image so Ctrl+V pastes next to it.
        const after = document.createRange();
        after.setStartAfter(img);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
      }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      ensureHistoryBase();
      imgCur.remove();
      hideImgHandle();
      setHtml(currentHtml());
      commitHistory();
    } else if (e.key === 'Escape') {
      hideImgHandle();
    } else if (e.key === 'Enter' || e.key.length === 1 ||
               e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' ||
               e.key === 'PageUp' || e.key === 'PageDown' || e.key === 'Tab') {
      // Any normal editing key leaves image-selection mode. Without this the
      // frame stayed active and a later Backspace deleted the image instead
      // of the text the user was editing.
      hideImgHandle();
    }
  });

  function insertHtmlAtPoint(html, x, y) {
    let range = null;
    if (document.caretRangeFromPoint) {
      range = document.caretRangeFromPoint(x, y);
    } else if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(x, y);
      if (pos) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
      }
    }
    if (!range || !ed.contains(range.startContainer)) {
      ed.focus();
      range = document.createRange();
      range.selectNodeContents(ed);
      range.collapse(false);
    }
    const frag = range.createContextualFragment(html);
    const last = frag.lastChild;
    range.insertNode(frag);
    if (last) {
      const after = document.createRange();
      after.setStartAfter(last);
      after.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(after);
    }
    return last;
  }

  function placeCaretAtEnd(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  let savedRange = null;
  const selValid = (r) => r && r.startContainer && r.startContainer.isConnected && ed.contains(r.startContainer);
  const saveSel = () => {
    const s = window.getSelection();
    if (s && s.rangeCount && selValid(s.getRangeAt(0))) savedRange = s.getRangeAt(0).cloneRange();
  };
  const captureScroll = () => {
    const entries = [];
    let n = wrap;
    while (n && n instanceof HTMLElement) {
      entries.push({ el: n, top: n.scrollTop, left: n.scrollLeft });
      n = n.parentElement;
    }
    entries.push({ el: document.scrollingElement || document.documentElement, top: (document.scrollingElement || document.documentElement).scrollTop, left: (document.scrollingElement || document.documentElement).scrollLeft, win: true });
    return entries;
  };
  const restoreScroll = (entries) => {
    for (const e of entries || []) {
      if (e.win) window.scrollTo(e.left || 0, e.top || 0);
      else { e.el.scrollTop = e.top; e.el.scrollLeft = e.left; }
    }
  };
  const restoreSel = (force = false) => {
    const s = window.getSelection();
    if (!s) return;
    const cur = s.rangeCount ? s.getRangeAt(0) : null;
    if (!force && selValid(cur)) return; // aktuelle Selektion ist brauchbar, nichts restaurieren
    if (selValid(savedRange)) {
      const scroll = captureScroll();
      s.removeAllRanges();
      s.addRange(savedRange);
      restoreScroll(scroll);
      requestAnimationFrame(() => restoreScroll(scroll));
    }
  };

  /* ---------- Undo/redo history ---------- */
  let historyStack = [];
  let historyIndex = -1;
  let historyTimer = null;
  let applyingHistory = false;

  function captureSelectionOffsets(root = ed) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !selValid(sel.getRangeAt(0))) return null;
    const r = sel.getRangeAt(0);
    if (!root.contains(r.startContainer) || !root.contains(r.endContainer)) return null;
    return {
      start: domOffsetAtPoint(root, r.startContainer, r.startOffset),
      end: domOffsetAtPoint(root, r.endContainer, r.endOffset),
    };
  }
  function setSelectionOffsets(sel, root = ed) {
    if (!sel) { placeCaretAtEnd(root); return; }
    const startPt = domPointAtOffset(root, sel.start, false);
    const endPt = domPointAtOffset(root, sel.end, true);
    let range = null;
    if (startPt && endPt) {
      try {
        range = document.createRange();
        range.setStart(startPt.node, startPt.offset);
        range.setEnd(endPt.node, endPt.offset);
      } catch { range = null; }
    }
    if (!range) {
      const placeholder = root.querySelector(':scope > p');
      range = document.createRange();
      if (placeholder && !root.textContent.trim()) {
        range.selectNodeContents(placeholder);
        range.collapse(false);
      } else {
        range.selectNodeContents(root);
        range.collapse(false);
      }
    }
    const s = window.getSelection();
    if (s) { s.removeAllRanges(); s.addRange(range); }
    savedRange = range.cloneRange();
  }
  function captureSnapshot() {
    return { html: canonicalHtml(), sel: captureSelectionOffsets() };
  }
  function pushHistorySnapshot(snap = captureSnapshot()) {
    if (applyingHistory) return;
    const cur = historyStack[historyIndex];
    if (cur && cur.html === snap.html) return;
    historyStack = historyStack.slice(0, historyIndex + 1);
    historyStack.push(snap);
    if (historyStack.length > 100) historyStack.shift();
    historyIndex = historyStack.length - 1;
  }
  function resetHistory() {
    if (historyTimer) { clearTimeout(historyTimer); historyTimer = null; }
    historyStack = [captureSnapshot()];
    historyIndex = 0;
  }
  function scheduleHistory() {
    if (applyingHistory) return;
    if (historyTimer) clearTimeout(historyTimer);
    historyTimer = setTimeout(() => {
      historyTimer = null;
      pushHistorySnapshot();
    }, 500);
  }
  function flushHistory() {
    if (historyTimer) {
      clearTimeout(historyTimer);
      historyTimer = null;
      pushHistorySnapshot();
    }
  }
  function ensureHistoryBase() { flushHistory(); }
  function commitHistory() {
    if (historyTimer) { clearTimeout(historyTimer); historyTimer = null; }
    pushHistorySnapshot();
  }
  function applyHistory(index) {
    if (index < 0 || index >= historyStack.length) return;
    if (historyTimer) { clearTimeout(historyTimer); historyTimer = null; }
    const snap = historyStack[index];
    historyIndex = index;
    applyingHistory = true;
    try {
      hideImgHandle();
      closeMenu();
      closeLinkPop();
      closeAltPop();
      closeMathPop();
      dismissPaste();
      hideTableBar();
      hideCodeBar();
      bubbleEl.hidden = true;
      ed.innerHTML = snap.html;
      hydrateMath(ed);
      applyWidthFallback();
      setHtml(currentHtml());
      setSelectionOffsets(snap.sel);
    } finally {
      applyingHistory = false;
    }
    updateBubble();
    updateBlockLabel();
    updateTableBar();
    updateCodeBar();
  }
  function undo() {
    flushHistory();
    if (historyIndex > 0) applyHistory(historyIndex - 1);
  }
  function redo() {
    flushHistory();
    if (historyIndex < historyStack.length - 1) applyHistory(historyIndex + 1);
  }
  resetHistory();

  // ---- Table resize (col width / row height) ----
  let tableResize = null;
  function clearTableResize() { tableResize = null; wrap.classList.remove('table-resizing'); }
  function hitResizeHandle(e) {
    const cell = e.target.closest ? e.target.closest('td,th') : null;
    if (!cell || !ed.contains(cell)) return null;
    const rect = cell.getBoundingClientRect();
    const x = e.clientX, y = e.clientY;
    const edge = 5;
    const nearRight = Math.abs(x - rect.right) <= edge && y >= rect.top && y <= rect.bottom;
    const nearBottom = Math.abs(y - rect.bottom) <= edge && x >= rect.left && x <= rect.right;
    if (!nearRight && !nearBottom) return null;
    const table = cell.closest('table');
    if (!table) return null;
    const row = cell.parentElement;
    const colIndex = directRowCells(row).indexOf(cell);
    if (nearRight && colIndex >= 0) {
      return { type:'col', table, colIndex, startX:x, startW: rect.width };
    }
    if (nearBottom) {
      return { type:'row', row, startY:y, startH: rect.height };
    }
    return null;
  }
  ed.addEventListener('mousemove', (e) => {
    if (tableResize) {
      if (tableResize.type === 'col') {
        const dx = e.clientX - tableResize.startX;
        setColWidth(tableResize.table, tableResize.colIndex, tableResize.startW + dx, tableResize.startWidths);
      } else if (tableResize.type === 'row') {
        const dy = e.clientY - tableResize.startY;
        setRowHeight(tableResize.row, tableResize.startH + dy);
      }
      return;
    }
    const hit = hitResizeHandle(e);
    if (hit && hit.type === 'col') ed.style.cursor = 'col-resize';
    else if (hit && hit.type === 'row') ed.style.cursor = 'row-resize';
    else if (ed.style.cursor === 'col-resize' || ed.style.cursor === 'row-resize') ed.style.cursor = '';
  });
  ed.addEventListener('mousedown', (e) => {
    if (readOnly) return;
    const hit = hitResizeHandle(e);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    ensureHistoryBase();
    if (hit.type === 'col') {
      hit.startWidths = snapshotColWidths(hit.table);
      hit.startW = hit.startWidths[hit.colIndex] || hit.startW;
    }
    tableResize = hit;
    wrap.classList.add('table-resizing');
  });
  window.addEventListener('mousemove', (e) => {
    if (!tableResize) return;
    if (tableResize.type === 'col') {
      const dx = e.clientX - tableResize.startX;
      setColWidth(tableResize.table, tableResize.colIndex, tableResize.startW + dx, tableResize.startWidths);
    } else if (tableResize.type === 'row') {
      const dy = e.clientY - tableResize.startY;
      setRowHeight(tableResize.row, tableResize.startH + dy);
    }
  });
  window.addEventListener('mouseup', () => {
    if (!tableResize) return;
    clearTableResize();
    setHtml(currentHtml());
    commitHistory();
    updateTableBar();
  });

  ed.oninput = () => { setHtml(currentHtml()); };
  ed.onkeyup = saveSel;
  ed.onmouseup = saveSel;

  // Checklist: clicking an item toggles it
  ed.addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (li && li.parentElement.classList.contains('checklist')) {
      ensureHistoryBase();
      li.classList.toggle('checked');
      setHtml(currentHtml());
      commitHistory();
    }
  });

  /* ---------- Rich-text commands, menus, bubble and paste bar ---------- */
  const SAMPLE_HTML = '<b>Kreta</b> – <i>Highlight</i>: <span style="background-color:#fde68a;color:#166534;font-family:Georgia;font-size:17px">Elafonisi-Strand</span> mit <a href="https://example.com" target="_blank" rel="noopener">Link</a> und <code>Bus 90</code>.';

  const CMD = {
    p:          { id: 'p',          ico: '¶',   label: tr('Absatz'),               hint: tr('Text'),    aliases: ['text', 'paragraph', 'absatz'] },
    h1:         { id: 'h1',         ico: 'H1',  label: tr('Überschrift 1'),        hint: '#',           aliases: ['heading', 'titel', 'überschrift'] },
    h2:         { id: 'h2',         ico: 'H2',  label: tr('Überschrift 2'),        hint: '##',          aliases: ['heading', 'titel', 'überschrift'] },
    h3:         { id: 'h3',         ico: 'H3',  label: tr('Überschrift 3'),        hint: '###',         aliases: ['heading', 'titel', 'überschrift'] },
    quote:      { id: 'quote',      ico: '„',   label: tr('Zitat'),                hint: '>',           aliases: ['blockquote', 'quote'] },
    calloutInfo:     { id: 'calloutInfo',     ico: 'i', label: tr('Hinweis'),      hint: ':::', aliases: ['callout', 'hinweis', 'info'] },
    calloutWarn:     { id: 'calloutWarn',     ico: '!', label: tr('Warnung'),      hint: ':::', aliases: ['callout', 'warnung', 'warning', 'achtung'] },
    calloutDecision: { id: 'calloutDecision', ico: '◈', label: tr('Entscheidung'), hint: ':::', aliases: ['callout', 'entscheidung', 'decision', 'adr'] },
    ul:         { id: 'ul',         ico: '•',   label: tr('Aufzählung'),           hint: '-',           aliases: ['liste', 'bullets', 'list'] },
    ol:         { id: 'ol',         ico: '1.',  label: tr('Nummerierte Liste'),    hint: '1.',          aliases: ['liste', 'numbered', 'list'] },
    check:      { id: 'check',      ico: '☑',   label: tr('Checkliste'),           hint: '[]',          aliases: ['todo', 'aufgaben', 'checklist'] },
    code:       { id: 'code',       ico: '</>', label: tr('Code-Block'),           hint: '```',         aliases: ['code', 'pre', 'codeblock'] },
    hr:         { id: 'hr',         ico: '―',   label: tr('Trennlinie'),           hint: '---',         aliases: ['linie', 'divider', 'line'] },
    link:       { id: 'link',       ico: '↗',   label: tr('Link'),                 hint: tr('Strg+Umschalt+K'), aliases: ['link', 'url', 'verweis'] },
    image:      { id: 'image',      ico: '▣',   label: tr('Bild einfügen'),        aliases: ['foto', 'image', 'picture'] },
    math:       { id: 'math',       ico: '∑',   label: tr('Formel'),               hint: '$…$', aliases: ['formel', 'math', 'mathe', 'latex', 'gleichung'] },
    mathblock:  { id: 'mathblock',  ico: '∑',   label: tr('Formelblock'),          hint: '$$…$$', aliases: ['formelblock', 'formel', 'math', 'latex', 'gleichung'] },
    table:      { id: 'table',      ico: '▦',   label: tr('Tabelle'),              hint: '3×3', aliases: ['tabelle', 'table', 'raster'] },
    screenshot: { id: 'screenshot', ico: '◉',   label: tr('Screenshot'),           aliases: ['shot', 'screenshot'] },
    clear:      { id: 'clear',      ico: 'Tx',  label: tr('Formatierung löschen'), hint: tr('Strg+Leertaste'), aliases: ['clear', 'reset', 'formatierung'] },
    pasteDemo:  { id: 'pasteDemo',  ico: '⧉',   label: tr('Einfügen testen'),      hint: tr('Beispiel'), aliases: ['paste', 'beispiel', 'einfügen'] },
  };

  const MENUS = {
    slash: [
      { title: tr('Text & Überschriften'), ids: ['p', 'h1', 'h2', 'h3'] },
      { title: tr('Aufzählungen'),         ids: ['ul', 'ol', 'check'] },
      { title: tr('Code & Zitat'),         ids: ['code', 'quote', 'calloutInfo', 'calloutWarn', 'calloutDecision'] },
      { title: tr('Einfügen'),             ids: ['link', 'image', 'table', 'math', 'mathblock', 'hr', 'screenshot'] },
    ],
    text: [{ title: '', ids: ['p', 'h1', 'h2', 'h3'] }],
    list: [{ title: '', ids: ['ul', 'ol', 'check'] }],
    codeblock: [{ title: '', ids: ['code', 'quote', 'calloutInfo', 'calloutWarn', 'calloutDecision'] }],
    insert: [{ title: '', ids: ['link', 'image', 'table', 'math', 'mathblock', 'hr', 'screenshot'] }],
    more: [
      { title: tr('Formatierung'), ids: ['clear'] },
      { title: tr('Ausprobieren'), ids: ['pasteDemo'] },
    ],
  };

  const BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, blockquote, pre, li, div';
  function currentBlock() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    let node = sel.anchorNode;
    if (!node || !ed.contains(node)) return null;
    if (node.nodeType === 3) node = node.parentElement;
    if (!node) return null;
    const block = node.closest ? node.closest(BLOCK_SELECTOR) : null;
    return block === ed ? null : block;
  }
  function placeCaret(node, atStart = false) {
    ed.focus();
    const r = document.createRange();
    r.selectNodeContents(node);
    r.collapse(!!atStart);
    const s = window.getSelection();
    if (!s) return;
    s.removeAllRanges();
    s.addRange(r);
  }
  function cleanupEmptyHeadings() {
    for (const h of ed.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      if (!h.textContent.trim() && !h.querySelector('img')) h.remove();
    }
  }

  function insertCallout(kind) {
    const safe = ['info','warning','decision'].includes(kind) ? kind : 'info';
    const block = currentBlock();
    // If inside a callout already, just change its kind.
    let node = window.getSelection()?.anchorNode;
    if (node && node.nodeType === 3) node = node.parentElement;
    const existing = node && node.closest ? node.closest('[data-callout]') : null;
    if (existing && ed.contains(existing)) {
      existing.setAttribute('data-callout', safe);
      setHtml(currentHtml());
      commitHistory();
      updateBlockLabel();
      return;
    }
    const div = document.createElement('div');
    div.setAttribute('data-callout', safe);
    const inner = block && !['UL','OL','TABLE','PRE'].includes(block.tagName) ? block : null;
    if (inner && inner !== ed) {
      // move block content into callout
      while (inner.firstChild) div.appendChild(inner.firstChild);
      if (!div.textContent.trim() && !div.querySelector('img,[data-math]')) div.innerHTML = '<br>';
      inner.replaceWith(div);
    } else {
      div.innerHTML = '<br>';
      insertBlockAtSelection(div);
    }
    placeCaret(div, false);
    setHtml(currentHtml());
    commitHistory();
    updateBlockLabel();
  }
  const ensureCaret = () => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !selValid(sel.getRangeAt(0))) placeCaretAtEnd(ed);
  };
  const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

  /* ---------- Formatierung löschen ---------- */
  function isInlineElement(el) {
    return !!(el && el.nodeType === 1 && el !== ed && el.matches && el.matches(INLINE_FORMAT_SELECTOR));
  }
  // Split inline wrappers around a boundary marker so clearing formatting only
  // affects the selected text and leaves formatting on unselected neighbours.
  function splitInlineAtMarker(marker, stopEl) {
    while (marker.parentNode && marker.parentNode !== stopEl) {
      const parent = marker.parentNode;
      if (!isInlineElement(parent)) break;
      const grand = parent.parentNode;
      if (!grand) break;
      const right = parent.cloneNode(false);
      let n = marker.nextSibling;
      while (n) {
        const next = n.nextSibling;
        right.appendChild(n);
        n = next;
      }
      parent.removeChild(marker);
      const afterParent = parent.nextSibling;
      grand.insertBefore(marker, afterParent);
      grand.insertBefore(right, marker.nextSibling);
    }
  }
  function cleanupEmptyInline(root) {
    if (!root || !root.querySelectorAll) return;
    for (const el of [...root.querySelectorAll(INLINE_FORMAT_SELECTOR)]) {
      if (!el.textContent && !el.querySelector('img, br')) el.remove();
    }
  }
  function clearRangeInBlock(block, range) {
    if (!range || range.collapsed) return null;
    const startMarker = document.createComment('cf');
    const endMarker = document.createComment('cf');
    const rStart = range.cloneRange();
    const rEnd = range.cloneRange();
    // Insert the end marker first: splitting at the later offset keeps the
    // earlier start offset in the original text node valid.
    rEnd.collapse(false);
    rEnd.insertNode(endMarker);
    rStart.collapse(true);
    rStart.insertNode(startMarker);
    splitInlineAtMarker(startMarker, block);
    splitInlineAtMarker(endMarker, block);
    if (startMarker.parentNode !== endMarker.parentNode) {
      startMarker.remove();
      endMarker.remove();
      return null;
    }

    const r = document.createRange();
    r.setStartAfter(startMarker);
    r.setEndBefore(endMarker);
    const frag = r.extractContents();
    clearInlineFormatting(frag);
    const nodes = [...frag.childNodes];
    endMarker.parentNode.insertBefore(frag, endMarker);
    const first = nodes.length ? nodes[0] : null;
    const last = nodes.length ? nodes[nodes.length - 1] : null;
    startMarker.remove();
    endMarker.remove();
    cleanupEmptyInline(block);
    return first && last && first.isConnected && last.isConnected ? { first, last } : null;
  }
  function clearFormatting() {
    if (readOnly) return;
    ed.focus();
    restoreSel();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !selValid(sel.getRangeAt(0))) return;
    ensureHistoryBase();

    if (sel.isCollapsed) {
      const block = currentBlock();
      if (block) clearInlineFormatting(block);
      setHtml(currentHtml());
      commitHistory();
      updateBubble();
      updateBlockLabel();
      return;
    }

    const range = sel.getRangeAt(0).cloneRange();
    const allBlocks = [...ed.querySelectorAll(BLOCK_SELECTOR)];
    const intersecting = allBlocks.filter((el) => range.intersectsNode(el));
    // Only process the innermost blocks; extracting across block boundaries
    // would clone paragraphs into each other and create extra visual lines.
    const blocks = intersecting.filter((el) =>
      !intersecting.some((other) => other !== el && el.contains(other)));
    const targets = blocks.length ? blocks : [ed];

    const entries = [];
    for (const block of targets) {
      const br = document.createRange();
      br.selectNodeContents(block);
      const sub = document.createRange();
      if (range.compareBoundaryPoints(Range.START_TO_START, br) <= 0) {
        sub.setStart(br.startContainer, br.startOffset);
      } else {
        sub.setStart(range.startContainer, range.startOffset);
      }
      if (range.compareBoundaryPoints(Range.END_TO_END, br) >= 0) {
        sub.setEnd(br.endContainer, br.endOffset);
      } else {
        sub.setEnd(range.endContainer, range.endOffset);
      }
      if (!sub.collapsed) entries.push({ block, sub });
    }

    const cleared = [];
    for (const { block, sub } of entries) {
      const res = clearRangeInBlock(block, sub);
      if (res) cleared.push(res);
    }
    if (cleared.length) {
      const first = cleared[0].first;
      const last = cleared[cleared.length - 1].last;
      if (first && last && first.isConnected && last.isConnected) {
        const nr = document.createRange();
        nr.setStartBefore(first);
        nr.setEndAfter(last);
        sel.removeAllRanges();
        sel.addRange(nr);
      }
    }
    setHtml(currentHtml());
    commitHistory();
    updateBubble();
    updateBlockLabel();
  }

  /* ---------- Paste bar (rich / structure / plain text) ---------- */
  let pasteState = null;
  function dismissPaste() {
    pasteState = null;
    pasteBarEl.hidden = true;
  }
  function positionPasteBar() {
    if (!pasteState || !pasteState.nodes.length) return;
    const last = pasteState.nodes[pasteState.nodes.length - 1];
    if (!last || !last.isConnected) { dismissPaste(); return; }
    ensurePositioned();
    const range = document.createRange();
    range.selectNode(last);
    const rect = range.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    pasteBarEl.hidden = false;
    const bw = pasteBarEl.offsetWidth || 320;
    const bh = pasteBarEl.offsetHeight || 34;
    let left = rect.right - wr.left - bw;
    if (left < 8) left = Math.max(8, rect.left - wr.left);
    if (left + bw > wr.width - 8) left = wr.width - bw - 8;
    let top = rect.bottom - wr.top + 8;
    if (top + bh > wr.height - 8) top = rect.top - wr.top - bh - 8;
    pasteBarEl.style.left = Math.max(8, left) + 'px';
    pasteBarEl.style.top = Math.max(8, top) + 'px';
  }
  function applyPasteMode(mode) {
    const st = pasteState;
    if (!st) return;
    for (const n of st.nodes) { if (n.parentNode) n.parentNode.removeChild(n); }
    st.nodes = [];

    const frag = document.createDocumentFragment();
    if (mode === 'text') {
      const lines = st.variants.text.split('\n');
      lines.forEach((line, i) => {
        if (i) frag.appendChild(document.createElement('br'));
        if (line) frag.appendChild(document.createTextNode(line));
      });
    } else {
      const tpl = document.createElement('template');
      tpl.innerHTML = st.variants[mode];
      while (tpl.content.firstChild) frag.appendChild(tpl.content.firstChild);
    }

    const nodes = [...frag.childNodes];
    if (st.marker && st.marker.parentNode) st.marker.parentNode.insertBefore(frag, st.marker);
    else if (st.afterNode && st.afterNode.parentNode === st.parent) st.parent.insertBefore(frag, st.afterNode);
    else st.parent.appendChild(frag);
    st.nodes = nodes;
    if (st.marker) { st.marker.remove(); st.marker = null; }
    st.active = mode;

    for (const btn of pasteBarEl.querySelectorAll('button[data-paste]')) {
      btn.classList.toggle('active', btn.dataset.paste === mode);
    }
    if (nodes.length) {
      const caret = document.createRange();
      caret.setStartAfter(nodes[nodes.length - 1]);
      caret.collapse(true);
      const sel = window.getSelection();
      if (sel) { sel.removeAllRanges(); sel.addRange(caret); }
    }
    hydrateMath(ed);
    applyAllTableSizing();
    setHtml(currentHtml());
    commitHistory();
    positionPasteBar();
  }
  function startPaste(html) {
    if (readOnly) return;
    ensureCaret();
    ed.focus();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    ensureHistoryBase();
    const range = sel.getRangeAt(0).cloneRange();
    range.deleteContents();
    const marker = document.createComment('paste');
    range.insertNode(marker);
    const parent = marker.parentNode;
    const afterNode = marker.nextSibling;
    const sanitized = sanitizePastedHtml(html);
    pasteState = {
      marker, parent, afterNode, nodes: [], active: null,
      variants: {
        rich: sanitized,
        structure: structureOnly(sanitized),
        text: htmlToPlain(html),
      },
    };
    pasteBarEl.hidden = false;
    applyPasteMode('rich');
  }
  function runDemoPaste() {
    ed.focus();
    restoreSel();
    ensureCaret();
    startPaste(SAMPLE_HTML);
  }

  /* ---------- Tables ---------- */
  function closestTableCell(node) {
    if (!node) return null;
    if (node.nodeType === 3) node = node.parentElement;
    if (!node || !node.closest) return null;
    const cell = node.closest('td, th');
    return cell && ed.contains(cell) ? cell : null;
  }
  function selectedTableCellFromSelection() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!selValid(range)) return null;
    return closestTableCell(range.startContainer);
  }
  function selectedTableCell() {
    return selectedTableCellFromSelection() ||
      (selValid(savedRange) ? closestTableCell(savedRange.startContainer) : null);
  }
  function directTableRows(table) {
    const rows = [];
    for (const ch of table ? table.children : []) {
      if (ch.tagName === 'TR') rows.push(ch);
      else if (ch.tagName === 'THEAD' || ch.tagName === 'TBODY' || ch.tagName === 'TFOOT') {
        for (const tr of ch.children) if (tr.tagName === 'TR') rows.push(tr);
      }
    }
    return rows;
  }
  function directRowCells(tr) {
    return tr ? [...tr.children].filter((c) => c.tagName === 'TD' || c.tagName === 'TH') : [];
  }
  function isHeaderTableRow(tr) {
    if (!tr) return false;
    if (tr.parentElement && tr.parentElement.tagName === 'THEAD') return true;
    const cells = directRowCells(tr);
    return cells.length > 0 && cells.every((c) => c.tagName === 'TH');
  }
  function selectedTableCells() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return [];
    const r = sel.getRangeAt(0);
    if (r.collapsed) {
      const c = selectedTableCellFromSelection();
      return c ? [c] : [];
    }
    const cells = [];
    for (const cell of ed.querySelectorAll('td,th')) {
      try { if (r.intersectsNode(cell)) cells.push(cell); } catch {}
    }
    return cells;
  }
  function makeTableCell(tag) {
    const cell = document.createElement(tag === 'th' ? 'th' : 'td');
    cell.innerHTML = '<br>';
    return cell;
  }
  function placeCaretInCell(cell) {
    if (!cell || !cell.isConnected) return;
    ed.focus();
    if (!cell.firstChild) cell.appendChild(document.createElement('br'));
    const r = document.createRange();
    if (cell.childNodes.length === 1 && cell.firstChild.nodeName === 'BR') {
      r.setStart(cell, 0);
      r.collapse(true);
    } else {
      r.selectNodeContents(cell);
      r.collapse(false);
    }
    const s = window.getSelection();
    if (s) { s.removeAllRanges(); s.addRange(r); }
    saveSel();
  }
  function tableContextFromSelection() {
    const cell = selectedTableCell();
    if (!cell) return null;
    const table = cell.closest('table');
    if (!table || !ed.contains(table)) return null;
    return { cell, table, row: cell.parentElement };
  }
  function ensureTableBody(table) {
    for (const ch of table.children) if (ch.tagName === 'TBODY') return ch;
    const tbody = document.createElement('tbody');
    table.appendChild(tbody);
    return tbody;
  }
  function createTableRow(cellCount, header) {
    const tr = document.createElement('tr');
    for (let i = 0; i < cellCount; i++) tr.appendChild(makeTableCell(header ? 'th' : 'td'));
    return tr;
  }
  function insertTable(rows = 3, cols = 3) {
    if (readOnly) return;
    ed.focus();
    restoreSel(true);
    ensureHistoryBase();
    hideImgHandle();
    closeMenu();
    dismissPaste();
    const table = document.createElement('table');
    const colgroup = document.createElement('colgroup');
    const defaultW = 160;
    for (let c = 0; c < cols; c++) {
      const col = document.createElement('col');
      col.setAttribute('data-width', String(defaultW));
      col.style.width = defaultW + 'px';
      colgroup.appendChild(col);
    }
    table.appendChild(colgroup);
    table.style.tableLayout = 'fixed';
    table.style.width = (defaultW * cols) + 'px';
    const thead = document.createElement('thead');
    thead.appendChild(createTableRow(cols, true));
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    for (let r = 1; r < rows; r++) tbody.appendChild(createTableRow(cols, false));
    if (tbody.children.length) table.appendChild(tbody);

    const sel = window.getSelection();
    const range = sel && sel.rangeCount && selValid(sel.getRangeAt(0)) ? sel.getRangeAt(0) : null;
    let top = null;
    if (range) {
      let n = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
      const tableAncestor = n && n.closest ? n.closest('table') : null;
      if (tableAncestor && ed.contains(tableAncestor)) top = tableAncestor;
      else {
        while (n && n.parentElement && n.parentElement !== ed) n = n.parentElement;
        if (n && n.parentElement === ed) top = n;
      }
    }
    const isEmptyPara = top && top.tagName === 'P' && !top.textContent.trim() &&
      !top.querySelector('img, hr, table, [data-math]');
    if (isEmptyPara) top.replaceWith(table);
    else if (top) top.parentNode.insertBefore(table, top.nextSibling);
    else ed.appendChild(table);
    const next = table.nextElementSibling;
    if (!next || next.tagName === 'TABLE') {
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      table.parentNode.insertBefore(p, table.nextSibling);
    }
    const firstCell = table.querySelector('th, td');
    if (firstCell) placeCaretInCell(firstCell);
    hydrateMath(ed);
    applyAllTableSizing();
    setHtml(currentHtml());
    commitHistory();
    updateBlockLabel();
    updateTableBar();
  }
  function addTableRow(ctx) {
    const { table, row } = ctx;
    const refCells = directRowCells(row);
    const colCount = Math.max(1, refCells.length);
    const newRow = createTableRow(colCount, false);
    if (row.parentElement && row.parentElement.tagName === 'THEAD') {
      const tbody = ensureTableBody(table);
      tbody.insertBefore(newRow, tbody.firstChild);
    } else {
      row.parentNode.insertBefore(newRow, row.nextSibling);
    }
    return directRowCells(newRow)[0] || null;
  }
  function ensureColGroup(table) {
    let cg = null;
    for (const ch of table.children) if (ch.tagName === 'COLGROUP') { cg = ch; break; }
    const colCount = Math.max(...directTableRows(table).map((tr) => directRowCells(tr).length), 0);
    if (!cg) {
      cg = document.createElement('colgroup');
      for (let i = 0; i < colCount; i++) cg.appendChild(document.createElement('col'));
      table.insertBefore(cg, table.firstChild);
      return cg;
    }
    const cols = [...cg.children].filter((c) => c.tagName === 'COL');
    while (cols.length < colCount) { const c = document.createElement('col'); cg.appendChild(c); cols.push(c); }
    while (cols.length > colCount) { cols.pop().remove(); }
    return cg;
  }
  function snapshotColWidths(table) {
    const cg = ensureColGroup(table);
    const cols = [...cg.children].filter((c) => c.tagName === 'COL');
    const firstRow = directTableRows(table)[0];
    const cells = firstRow ? directRowCells(firstRow) : [];
    const widths = cols.map((col, i) => {
      const w = Number(col.getAttribute('data-width')) || 0;
      if (w > 0) return w;
      const cell = cells[i];
      return cell ? Math.max(40, Math.round(cell.getBoundingClientRect().width)) : 120;
    });
    cols.forEach((col, i) => {
      const w = widths[i] || 120;
      col.setAttribute('data-width', String(w));
      col.style.width = w + 'px';
    });
    table.style.tableLayout = 'fixed';
    table.style.width = widths.reduce((a,b)=>a+b,0) + 'px';
    return widths;
  }
  function setColWidth(table, colIndex, width, startWidths) {
    const cg = ensureColGroup(table);
    const cols = [...cg.children].filter((c) => c.tagName === 'COL');
    const col = cols[colIndex];
    if (!col) return;
    const w = Math.max(40, Math.min(2000, Math.round(width)));
    col.setAttribute('data-width', String(w));
    col.style.width = w + 'px';
    // keep other columns at their snapshotted widths
    if (startWidths) {
      cols.forEach((c, i) => {
        if (i === colIndex) return;
        const sw = startWidths[i];
        if (sw) { c.setAttribute('data-width', String(sw)); c.style.width = sw + 'px'; }
      });
    }
    table.style.tableLayout = 'fixed';
    const total = cols.reduce((sum, c) => sum + (Number(c.getAttribute('data-width')) || Number(c.style.width) || 0), 0);
    if (total > 0) table.style.width = total + 'px';
  }
  function setRowHeight(row, height) {
    const h = Math.max(24, Math.min(2000, Math.round(height)));
    row.setAttribute('data-row-height', String(h));
    row.style.height = h + 'px';
    for (const cell of directRowCells(row)) cell.style.height = h + 'px';
  }
  function applyTableSizing(table) {
    if (!table) return;
    const cg = [...table.children].find((c) => c.tagName === 'COLGROUP');
    if (cg) {
      let has = false;
      let total = 0;
      const cols = [...cg.children].filter((c)=>c.tagName==='COL');
      for (const col of cols) {
        const w = Number(col.getAttribute('data-width')) || 0;
        if (w > 0) { col.style.width = w + 'px'; has = true; total += w; }
        else col.style.width = '';
      }
      if (has) {
        table.style.tableLayout = 'fixed';
        if (total > 0) table.style.width = total + 'px';
      }
    }
    for (const tr of directTableRows(table)) {
      const h = Number(tr.getAttribute('data-row-height')) || 0;
      if (h > 0) {
        tr.style.height = h + 'px';
        for (const cell of directRowCells(tr)) cell.style.height = h + 'px';
      }
    }
  }
  function applyAllTableSizing() {
    for (const t of ed.querySelectorAll('table')) applyTableSizing(t);
  }

  function addTableColumn(ctx) {
    const { table, row, cell } = ctx;
    const colIndex = directRowCells(row).indexOf(cell);
    const index = colIndex < 0 ? directRowCells(row).length : colIndex;
    for (const tr of directTableRows(table)) {
      const cells = directRowCells(tr);
      const newCell = makeTableCell(isHeaderTableRow(tr) ? 'th' : 'td');
      if (index >= cells.length) tr.appendChild(newCell);
      else cells[index].after(newCell);
    }
    const cg = [...table.children].find((c)=>c.tagName==='COLGROUP');
    if (cg) {
      const cols=[...cg.children].filter((c)=>c.tagName==='COL');
      const col=document.createElement('col');
      if (index >= cols.length) cg.appendChild(col); else cols[index].after(col);
    }
    const updated = directRowCells(row);
    return updated[Math.min(index + 1, updated.length - 1)] || null;
  }
  function deleteTable(ctx) {
    const { table } = ctx;
    const p = document.createElement('p');
    p.innerHTML = '<br>';
    if (table.parentNode) table.replaceWith(p);
    else ed.appendChild(p);
    return p;
  }
  function deleteTableRow(ctx) {
    const { table, row, cell } = ctx;
    const rows = directTableRows(table);
    if (rows.length <= 1) return deleteTable(ctx);
    const colIndex = Math.max(0, directRowCells(row).indexOf(cell));
    if (row.parentElement && row.parentElement.tagName === 'THEAD') {
      const next = rows[1];
      const tbody = next.parentElement;
      for (const oldCell of directRowCells(next)) {
        const th = document.createElement('th');
        for (const attr of oldCell.attributes) th.setAttribute(attr.name, attr.value);
        th.innerHTML = oldCell.innerHTML;
        oldCell.replaceWith(th);
      }
      row.replaceWith(next);
      if (tbody && tbody.tagName === 'TBODY' && !tbody.children.length) tbody.remove();
      const nextCells = directRowCells(next);
      return nextCells[Math.min(colIndex, nextCells.length - 1)] || null;
    }
    const rowIndex = rows.indexOf(row);
    const parent = row.parentNode;
    row.remove();
    if (parent && parent.tagName === 'TBODY' && !parent.children.length) parent.remove();
    const remaining = directTableRows(table);
    if (!remaining.length) return deleteTable(ctx);
    const targetRow = remaining[Math.min(rowIndex, remaining.length - 1)];
    const targetCells = directRowCells(targetRow);
    return targetCells[Math.min(colIndex, targetCells.length - 1)] || targetCells[0] || null;
  }
  function deleteTableColumn(ctx) {
    const { table, row, cell } = ctx;
    const rows = directTableRows(table);
    const colIndex = directRowCells(row).indexOf(cell);
    const maxCols = rows.reduce((max, tr) => Math.max(max, directRowCells(tr).length), 0);
    if (maxCols <= 1) return deleteTable(ctx);
    for (const tr of rows) {
      const cells = directRowCells(tr);
      if (cells.length <= 1) continue;
      const victim = cells[colIndex] || cells[cells.length - 1];
      if (victim) victim.remove();
    }
    const cg = [...table.children].find((c)=>c.tagName==='COLGROUP');
    if (cg) { const cols=[...cg.children].filter((c)=>c.tagName==='COL'); const victim=cols[colIndex]||cols[cols.length-1]; if(victim) victim.remove(); if(!cg.children.length) cg.remove(); }
    const remainingRows = directTableRows(table);
    const rowIndex = Math.max(0, rows.indexOf(row));
    const targetRow = remainingRows[Math.min(rowIndex, remainingRows.length - 1)] || remainingRows[0];
    const targetCells = directRowCells(targetRow);
    return targetCells[Math.min(Math.max(colIndex, 0), targetCells.length - 1)] || targetCells[0] || null;
  }
  function moveTableCell(cell, backward) {
    const table = cell.closest('table');
    if (!table) return;
    const rows = directTableRows(table);
    const cells = rows.flatMap((tr) => directRowCells(tr));
    const idx = cells.indexOf(cell);
    if (idx < 0) return;
    const targetIdx = idx + (backward ? -1 : 1);
    if (targetIdx < 0) return;
    let target = null;
    if (targetIdx >= cells.length) {
      if (backward) return;
      ensureHistoryBase();
      const lastRow = rows[rows.length - 1];
      const colCount = Math.max(1, directRowCells(lastRow).length);
      const newRow = createTableRow(colCount, false);
      if (lastRow.parentElement && lastRow.parentElement.tagName === 'THEAD') {
        ensureTableBody(table).appendChild(newRow);
      } else {
        lastRow.parentNode.insertBefore(newRow, lastRow.nextSibling);
      }
      target = directRowCells(newRow)[0] || null;
      if (target) placeCaretInCell(target);
      setHtml(currentHtml());
      commitHistory();
      updateTableBar();
      return;
    }
    target = cells[targetIdx];
    if (target) {
      placeCaretInCell(target);
      updateTableBar();
      updateBlockLabel();
    }
  }
  // ---- Table picker (NxM) ----
  const PICKER_MAX = 10;
  function buildTablePicker() {
    if (!tablePickerEl) return;
    const grid = tablePickerEl.querySelector('.table-picker-grid');
    const label = tablePickerEl.querySelector('.table-picker-label');
    grid.innerHTML = '';
    grid.style.gridTemplateColumns = `repeat(${PICKER_MAX}, 18px)`;
    for (let r = 1; r <= PICKER_MAX; r++) {
      for (let c = 1; c <= PICKER_MAX; c++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'table-picker-cell';
        cell.dataset.row = String(r);
        cell.dataset.col = String(c);
        grid.appendChild(cell);
      }
    }
    const paint = (rr, cc) => {
      for (const el of grid.querySelectorAll('.table-picker-cell')) {
        const on = Number(el.dataset.row) <= rr && Number(el.dataset.col) <= cc;
        el.classList.toggle('on', on);
      }
      label.textContent = rr && cc ? `${rr} × ${cc}` : tr('Tabelle');
    };
    grid.onmouseover = (e) => { const b=e.target.closest('.table-picker-cell'); if(b) paint(+b.dataset.row,+b.dataset.col); };
    grid.onmousedown = (e) => { const b=e.target.closest('.table-picker-cell'); if(!b) return; e.preventDefault(); hideTablePicker(); ed.focus(); restoreSel(true); insertTable(+b.dataset.row,+b.dataset.col); };
    grid.onmouseleave = () => paint(0,0);
    paint(0,0);
  }
  function showTablePicker() {
    if (!tablePickerEl) { insertTable(3,3); return; }
    buildTablePicker();
    ensurePositioned();
    const wr = wrap.getBoundingClientRect();
    let left = 16, top = 60;
    try { const sel = window.getSelection(); if (sel && sel.rangeCount) { const r = sel.getRangeAt(0).getBoundingClientRect(); if (r && (r.width||r.height)) { left=r.left-wr.left; top=r.bottom-wr.top+8; } } } catch {}
    tablePickerEl.style.left = Math.max(8, Math.min(left, wr.width - 220)) + 'px';
    tablePickerEl.style.top = Math.max(8, top) + 'px';
    tablePickerEl.hidden = false;
  }
  function hideTablePicker() { if (tablePickerEl) tablePickerEl.hidden = true; }
  if (tablePickerEl) tablePickerEl.addEventListener('mousedown', (e) => { if (e.target.closest('.table-picker-cell')) return; e.preventDefault(); });

  let tableContext = null;
  function hideTableBar() {
    tableContext = null;
    if (tableBarEl) {
      tableBarEl.hidden = true;
      const menu = tableBarEl.querySelector('.table-bg-menu');
      const btn = tableBarEl.querySelector('.table-bg-btn');
      if (menu) menu.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
      tableBarEl.style.overflow = '';
    }
  }
  function positionTableBar() {
    if (!tableContext || !tableContext.table || !tableContext.table.isConnected) {
      hideTableBar();
      return;
    }
    ensurePositioned();
    const rect = tableContext.table.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const bw = tableBarEl.offsetWidth || 420;
    const bh = tableBarEl.offsetHeight || 34;
    let left = rect.right - wr.left - bw;
    if (left < 8) left = Math.max(8, rect.left - wr.left);
    if (left + bw > wr.width - 8) left = Math.max(8, wr.width - bw - 8);
    let top = rect.top - wr.top - bh - 6;
    if (top < 8) top = rect.bottom - wr.top + 6;
    tableBarEl.style.left = Math.max(8, left) + 'px';
    tableBarEl.style.top = Math.max(8, top) + 'px';
  }
  function updateTableBar() {
    if (readOnly || !tableBarEl) { hideTableBar(); return; }
    const cell = selectedTableCellFromSelection();
    if (!cell) { hideTableBar(); return; }
    const table = cell.closest('table');
    if (!table || !ed.contains(table)) { hideTableBar(); return; }
    tableContext = { cell, table, row: cell.parentElement };
    tableBarEl.hidden = false;
    positionTableBar();
  }
  /* ---------- Code block language bar ---------- */
  let codeContext = null;
  function hideCodeLangMenu() {
    if (!codeLangMenuEl) return;
    codeLangMenuEl.hidden = true;
    const btn = codeBarEl && codeBarEl.querySelector('.code-lang-btn');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
  function hideCodeBar() {
    codeContext = null;
    hideCodeLangMenu();
    if (codeBarEl) codeBarEl.hidden = true;
  }
  function selectedCodeBlock() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!selValid(range)) return null;
    let node = range.startContainer;
    if (node.nodeType === 3) node = node.parentElement;
    const pre = node && node.closest ? node.closest('pre') : null;
    return pre && ed.contains(pre) ? pre : null;
  }
  function positionCodeLangMenu() {
    if (!codeLangMenuEl || codeLangMenuEl.hidden || !codeBarEl) return;
    const btn = codeBarEl.querySelector('.code-lang-btn');
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mw = codeLangMenuEl.offsetWidth || 200;
    const mh = codeLangMenuEl.offsetHeight || 240;
    const left = Math.max(8, Math.min(r.left, vw - mw - 8));
    let top = r.bottom + 4;
    if (top + mh > vh - 8) top = r.top - mh - 4;
    top = Math.max(8, Math.min(top, Math.max(8, vh - mh - 8)));
    codeLangMenuEl.style.left = left + 'px';
    codeLangMenuEl.style.top = top + 'px';
  }
  function renderCodeLangMenu(pre) {
    if (!codeLangMenuEl) return;
    const current = codeLanguageOf(pre);
    const values = CODE_LANGUAGE_VALUES.slice();
    if (current && !values.includes(current)) values.splice(1, 0, current);
    codeLangMenuEl.innerHTML = values.map((value) => {
      const active = value === current;
      return `<button type="button" class="code-lang-opt${active ? ' active' : ''}" role="menuitemradio" aria-checked="${active}" data-code-lang="${escAttr(value)}"><span>${escAttr(codeLanguageLabel(value))}</span><span class="code-lang-check" aria-hidden="true">✓</span></button>`;
    }).join('');
  }
  function openCodeLangMenu() {
    if (!codeContext || !codeContext.pre || !codeLangMenuEl) return;
    renderCodeLangMenu(codeContext.pre);
    codeLangMenuEl.hidden = false;
    const btn = codeBarEl && codeBarEl.querySelector('.code-lang-btn');
    if (btn) btn.setAttribute('aria-expanded', 'true');
    positionCodeLangMenu();
  }
  function positionCodeBar() {
    if (!codeContext || !codeContext.pre || !codeContext.pre.isConnected || !codeBarEl) {
      hideCodeBar();
      return;
    }
    ensurePositioned();
    const rect = codeContext.pre.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const bw = codeBarEl.offsetWidth || 190;
    const bh = codeBarEl.offsetHeight || 34;
    let left = rect.right - wr.left - bw;
    if (left < 8) left = Math.max(8, rect.left - wr.left);
    if (left + bw > wr.width - 8) left = Math.max(8, wr.width - bw - 8);
    const er = ed.getBoundingClientRect();
    const minTop = Math.max(8, er.top - wr.top + 8);
    const maxTop = Math.max(minTop, Math.min(er.bottom, window.innerHeight) - wr.top - bh - 8);
    let top = rect.top - wr.top - bh - 6;
    if (top < minTop) top = Math.max(minTop, rect.top - wr.top + 8);
    top = Math.max(minTop, Math.min(top, maxTop));
    codeBarEl.style.left = Math.max(8, left) + 'px';
    codeBarEl.style.top = top + 'px';
    positionCodeLangMenu();
  }
  function updateCodeBar() {
    if (readOnly || !codeBarEl) { hideCodeBar(); return; }
    const pre = selectedCodeBlock();
    if (!pre) { hideCodeBar(); return; }
    const same = !!(codeContext && codeContext.pre === pre);
    codeContext = { pre };
    if (!same) hideCodeLangMenu();
    const valueEl = codeBarEl.querySelector('.code-lang-value');
    if (valueEl) valueEl.textContent = codeLanguageLabel(codeLanguageOf(pre));
    codeBarEl.hidden = false;
    positionCodeBar();
  }
  function chooseCodeLanguage(value) {
    if (readOnly || !codeContext || !codeContext.pre || !codeContext.pre.isConnected) return;
    const pre = codeContext.pre;
    ensureHistoryBase();
    hideImgHandle();
    closeMenu();
    dismissPaste();
    hideCodeLangMenu();
    setCodeBlockLanguage(pre, value);
    setHtml(currentHtml());
    commitHistory();
    updateBlockLabel();
    updateCodeBar();
    ed.focus();
    restoreSel(true);
  }

  function runTableAction(action) {
    if (readOnly) return;
    const ctx = tableContextFromSelection();
    if (!ctx) { hideTableBar(); return; }
    ensureHistoryBase();
    hideImgHandle();
    closeMenu();
    dismissPaste();
    let focusEl = null;
    if (action === 'row-add') focusEl = addTableRow(ctx);
    else if (action === 'col-add') focusEl = addTableColumn(ctx);
    else if (action === 'row-del') focusEl = deleteTableRow(ctx);
    else if (action === 'col-del') focusEl = deleteTableColumn(ctx);
    else if (action === 'table-del') focusEl = deleteTable(ctx);
    else return;
    hydrateMath(ed);
    applyAllTableSizing();
    setHtml(currentHtml());
    if (focusEl && focusEl.isConnected) {
      if (focusEl.tagName === 'P') placeCaret(focusEl, true);
      else placeCaretInCell(focusEl);
    }
    commitHistory();
    updateBlockLabel();
    if (action === 'table-del') hideTableBar();
    else updateTableBar();
  }

  function splitMarkdownTableRow(line) {
    const raw = String(line || '').trim();
    if (!raw || !raw.includes('|')) return null;
    let str = raw;
    if (str.startsWith('|')) str = str.slice(1);
    if (str.endsWith('|')) {
      let backslashes = 0;
      for (let k = str.length - 2; k >= 0 && str[k] === '\\'; k--) backslashes++;
      if (backslashes % 2 === 0) str = str.slice(0, -1);
    }
    const cells = [];
    let cur = '';
    for (let k = 0; k < str.length; k++) {
      const ch = str[k];
      if (ch === '\\' && str[k + 1] === '|') {
        cur += '|';
        k++;
        continue;
      }
      if (ch === '|') {
        cells.push(cur.trim());
        cur = '';
        continue;
      }
      cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }
  function markdownTableToHtml(text) {
    const src = String(text || '').replace(/\r\n?/g, '\n');
    const lines = src.split('\n');
    let start = 0;
    while (start < lines.length && !lines[start].trim()) start++;
    let end = lines.length;
    while (end > start && !lines[end - 1].trim()) end--;
    if (end - start < 2) return '';
    const header = splitMarkdownTableRow(lines[start]);
    const delimiter = splitMarkdownTableRow(lines[start + 1]);
    if (!header || !delimiter || delimiter.length !== header.length) return '';
    const aligns = delimiter.map((cell) => {
      if (!/^:?-{3,}:?$/.test(cell)) return null;
      if (cell.startsWith(':') && cell.endsWith(':')) return 'center';
      if (cell.endsWith(':')) return 'right';
      if (cell.startsWith(':')) return 'left';
      return '';
    });
    if (aligns.some((a) => a === null)) return '';
    const bodyRows = [];
    let caption = '';
    for (let i = start + 2; i < end; i++) {
      if (!lines[i].trim()) continue;
      const cap = lines[i].match(/^\s*:\s+(.*)$/);
      if (cap) { caption = cap[1].trim(); continue; }
      const cells = splitMarkdownTableRow(lines[i]);
      if (!cells) return '';
      bodyRows.push(header.map((_, idx) => cells[idx] !== undefined ? cells[idx] : ''));
    }
    const esc = (v) => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const inline = (raw) => esc(raw)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');
    const cellHtml = (raw, tag, idx) => {
      const a = aligns[idx] ? ` data-align="${aligns[idx]}"` : '';
      return `<${tag}${a}>${inline(raw)}</${tag}>`;
    };
    const parts = [];
    if (caption) parts.push(`<caption>${esc(caption)}</caption>`);
    parts.push(`<thead><tr>${header.map((cell, idx) => cellHtml(cell, 'th', idx)).join('')}</tr></thead>`);
    if (bodyRows.length) {
      parts.push(`<tbody>${bodyRows.map((row) => `<tr>${row.map((cell, idx) => cellHtml(cell, 'td', idx)).join('')}</tr>`).join('')}</tbody>`);
    }
    return `<table>${parts.join('')}</table>`;
  }
  function insertHtmlAsBlock(html) {
    if (readOnly) return;
    ensureHistoryBase();
    hideImgHandle();
    closeMenu();
    dismissPaste();
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    if (!tpl.content.childNodes.length) return;
    const blockTags = new Set(['TABLE', 'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'PRE', 'BLOCKQUOTE', 'HR']);
    const frag = document.createDocumentFragment();
    let pending = [];
    const flushPending = () => {
      if (!pending.length) return;
      const meaningful = pending.some((n) => n.nodeType === 3 ? n.textContent.trim() : true);
      if (meaningful) {
        const p = document.createElement('p');
        pending.forEach((n) => p.appendChild(n));
        if (!p.textContent.trim() && !p.querySelector('br, img')) p.innerHTML = '<br>';
        frag.appendChild(p);
      }
      pending = [];
    };
    for (const node of [...tpl.content.childNodes]) {
      if (node.nodeType === 1 && blockTags.has(node.tagName)) {
        flushPending();
        frag.appendChild(node);
      } else {
        pending.push(node);
      }
    }
    flushPending();
    for (const cell of frag.querySelectorAll('th, td')) {
      const align = String(cell.getAttribute('data-align') || cell.getAttribute('align') || '').toLowerCase();
      if (['left', 'center', 'right'].includes(align)) cell.setAttribute('data-align', align);
      else cell.removeAttribute('data-align');
      cell.removeAttribute('align');
      if (!cell.childNodes.length) cell.innerHTML = '<br>';
    }
    const inserted = [...frag.childNodes];
    if (!inserted.length) return;
    const sel = window.getSelection();
    const range = sel && sel.rangeCount && selValid(sel.getRangeAt(0)) ? sel.getRangeAt(0) : null;
    let top = null;
    if (range) {
      let n = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
      const tableAncestor = n && n.closest ? n.closest('table') : null;
      if (tableAncestor && ed.contains(tableAncestor)) top = tableAncestor;
      else {
        while (n && n.parentElement && n.parentElement !== ed) n = n.parentElement;
        if (n && n.parentElement === ed) top = n;
      }
    }
    const isEmptyPara = top && top.tagName === 'P' && !top.textContent.trim() &&
      !top.querySelector('img, hr, table, [data-math]');
    if (isEmptyPara) top.replaceWith(frag);
    else if (top) top.parentNode.insertBefore(frag, top.nextSibling);
    else ed.appendChild(frag);
    const last = inserted[inserted.length - 1];
    if (last && last.nodeType === 1 && last.tagName === 'TABLE') {
      const next = last.nextElementSibling;
      if (!next || next.tagName === 'TABLE') {
        const p = document.createElement('p');
        p.innerHTML = '<br>';
        last.parentNode.insertBefore(p, last.nextSibling);
      }
    }
    let caretEl = null;
    if (last && last.isConnected) {
      let n = last.nextSibling;
      while (n) {
        if (n.nodeType === 1 && n.tagName === 'P') { caretEl = n; break; }
        n = n.nextSibling;
      }
      if (!caretEl && last.nodeType === 1 && last.tagName !== 'TABLE') caretEl = last;
    }
    if (!caretEl) {
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      if (last && last.parentNode) last.parentNode.insertBefore(p, last.nextSibling);
      else ed.appendChild(p);
      caretEl = p;
    }
    placeCaret(caretEl, true);
    hydrateMath(ed);
    applyAllTableSizing();
    setHtml(currentHtml());
    commitHistory();
    updateBlockLabel();
    updateTableBar();
    saveSel();
  }

  /* ---------- Block commands ---------- */
  function clearSlash(block) {
    if (!block) {
      const sel = window.getSelection();
      const node = sel && sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
      if (node && node.nodeType === 3) {
        node.textContent = node.textContent.replace(/^\/\S*/, '');
        placeCaret(ed, true);
      }
      return;
    }
    if (block.tagName === 'LI') {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      const t = walker.nextNode();
      if (t && t.textContent.startsWith('/')) t.textContent = '';
      placeCaret(block, true);
    } else {
      block.textContent = '';
      placeCaret(block, true);
    }
  }

  function cleanChecklistLi(li) {
    // Remove checkbox marker spans and unwrap single content wrapper.
    if (!li) return;
    for (const cb of [...li.querySelectorAll('span.cb')]) cb.remove();
    // If structure is <span>text</span> only, unwrap it for plain paragraphs.
    const kids = [...li.childNodes].filter((n) => !(n.nodeType === 3 && !n.textContent.trim()));
    if (kids.length === 1 && kids[0].nodeType === 1 && kids[0].tagName === 'SPAN' && !kids[0].attributes.length) {
      const span = kids[0];
      while (span.firstChild) li.insertBefore(span.firstChild, span);
      span.remove();
    }
    if (!li.textContent.trim() && !li.querySelector('img,br,hr')) li.innerHTML = '<br>';
  }

  function replaceListWithParagraphs(list) {
    if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) return;
    const sel = captureSelectionOffsets();
    const parent = list.parentNode;
    if (!parent) return;
    const items = [...list.children].filter((n) => n.tagName === 'LI');
    const out = [];
    for (const li of items) {
      const p = document.createElement('p');
      p.innerHTML = li.innerHTML;
      cleanChecklistLi(p);
      if (!p.textContent.trim() && !p.querySelector('img,br,hr')) p.innerHTML = '<br>';
      parent.insertBefore(p, list);
      out.push(p);
    }
    if (!out.length) {
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      parent.insertBefore(p, list);
      out.push(p);
    }
    list.remove();
    setSelectionOffsets(sel);
    if (!window.getSelection()?.rangeCount) placeCaret(out[out.length - 1], false);
    return out;
  }

  function convertListType(list, tagName, checklist) {
    if (!list) return;
    const sel = captureSelectionOffsets();
    const newList = document.createElement(tagName);
    if (checklist) newList.className = 'checklist';
    while (list.firstChild) newList.appendChild(list.firstChild);
    if (!checklist) {
      newList.classList.remove('checklist');
      // remove checkbox spans when leaving checklist mode
      for (const cb of [...newList.querySelectorAll('span.cb')]) cb.remove();
      // unwrap leftover single wrapper spans from checklist structure
      for (const li of [...newList.querySelectorAll('li')]) cleanChecklistLi(li);
    } else {
      // ensure checklist items have checkbox marker
      for (const li of [...newList.children].filter((n) => n.tagName === 'LI')) {
        if (!li.querySelector(':scope > span.cb')) {
          const cb = document.createElement('span');
          cb.className = 'cb';
          cb.setAttribute('contenteditable', 'false');
          li.insertBefore(cb, li.firstChild);
        }
      }
    }
    list.replaceWith(newList);
    setSelectionOffsets(sel);
  }

  function makeChecklist(block) {
    if (!block) return;
    const liCtx = block.tagName === 'LI' ? block : (block.closest ? block.closest('li') : null);
    const listCtx = liCtx ? liCtx.parentElement : null;
    const inChecklist = !!(listCtx && listCtx.tagName === 'UL' && listCtx.classList.contains('checklist'));
    if (inChecklist) return; // toggle handled by applyBlock
    if (liCtx && listCtx && (listCtx.tagName === 'UL' || listCtx.tagName === 'OL')) {
      convertListType(listCtx, 'ul', true);
      return;
    }
    if (block.closest && block.closest('ul.checklist')) return;
    const ul = document.createElement('ul');
    ul.className = 'checklist';
    const li = document.createElement('li');
    li.innerHTML = block.textContent.trim() ? block.innerHTML : '<br>';
    ul.appendChild(li);
    block.replaceWith(ul);
    placeCaret(li, false);
  }

  function makeHr(block) {
    let top = block;
    while (top && top.parentElement && top.parentElement !== ed) top = top.parentElement;
    const hr = document.createElement('hr');
    const p = document.createElement('p');
    p.innerHTML = '<br>';

    // Resolve a direct-child anchor from current selection if needed.
    if (!top || top.parentElement !== ed) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && ed.contains(sel.anchorNode)) {
        let node = sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
        while (node && node.parentElement && node.parentElement !== ed) node = node.parentElement;
        if (node && node.parentElement === ed) top = node;
      }
    }

    if (!top || top.parentElement !== ed) {
      // No block wrapper (bare text in editor): insert HR at caret position.
      const sel = window.getSelection();
      if (sel && sel.rangeCount && ed.contains(sel.anchorNode)) {
        const r = sel.getRangeAt(0).cloneRange();
        const after = r.cloneRange();
        after.selectNodeContents(ed);
        after.setStart(r.endContainer, r.endOffset);
        const afterFrag = after.extractContents();
        p.innerHTML = '';
        p.appendChild(afterFrag);
        if (!p.textContent.trim() && !p.querySelector('img,br,hr')) p.innerHTML = '<br>';
        r.collapse(true);
        r.insertNode(p);
        r.insertNode(hr);
        placeCaret(p, true);
        return;
      }
      ed.append(hr, p);
      placeCaret(p, true);
      return;
    }

    const isEmpty = !top.textContent.trim() &&
      !top.querySelector('img, hr, ul, ol, pre, blockquote, p, h1, h2, h3, h4, h5, h6') &&
      !(top.tagName === 'UL' || top.tagName === 'OL');
    if (isEmpty) {
      top.replaceWith(hr, p);
      placeCaret(p, true);
      return;
    }

    // If cursor is inside this block, split at caret: keep text before in current
    // block, put HR at cursor position, move text after into a new paragraph.
    const sel = window.getSelection();
    const range = (sel && sel.rangeCount && ed.contains(sel.anchorNode)) ? sel.getRangeAt(0) : null;
    const canSplit = range && top.contains(range.startContainer)
      && !['UL','OL','PRE','BLOCKQUOTE'].includes(top.tagName);
    if (canSplit) {
      const before = range.cloneRange();
      before.selectNodeContents(top);
      before.setEnd(range.startContainer, range.startOffset);
      const after = range.cloneRange();
      after.selectNodeContents(top);
      after.setStart(range.endContainer, range.endOffset);

      const isAtStart = before.toString().length === 0;
      const afterFragProbe = after.cloneContents();
      const isAtEnd = after.toString().length === 0 && !afterFragProbe.querySelector('img,br,hr');
      if (isAtStart) {
        top.parentNode.insertBefore(hr, top);
        placeCaret(top, true);
        return;
      }
      if (!isAtEnd) {
        const afterFrag = after.extractContents();
        p.innerHTML = '';
        p.appendChild(afterFrag);
        if (!p.textContent.trim() && !p.querySelector('img,br,hr')) p.innerHTML = '<br>';
        top.parentNode.insertBefore(hr, top.nextSibling);
        top.parentNode.insertBefore(p, hr.nextSibling);
        placeCaret(p, true);
        return;
      }
      // caret at end: insert hr after block, new paragraph after hr
      top.parentNode.insertBefore(hr, top.nextSibling);
      top.parentNode.insertBefore(p, hr.nextSibling);
      placeCaret(p, true);
      return;
    }

    // Default/fallback (e.g. lists/quote/code): insert after the block.
    top.parentNode.insertBefore(hr, top.nextSibling);
    top.parentNode.insertBefore(p, hr.nextSibling);
    placeCaret(p, true);
  }

  /* ---------- List nesting and exit ---------- */
  function listItemForSelection() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !selValid(sel.getRangeAt(0))) return null;
    let node = sel.anchorNode;
    if (!node || !ed.contains(node)) return null;
    if (node.nodeType === 3) node = node.parentElement;
    const li = node && node.closest ? node.closest('li') : null;
    if (!li || !ed.contains(li)) return null;
    const list = li.parentElement;
    if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) return null;
    return li;
  }
  function isEmptyListItem(li) {
    return !!li && !li.textContent.trim() && !li.querySelector('img, hr, ul, ol');
  }
  function indentListItem(li) {
    const prev = li.previousElementSibling;
    if (!prev || prev.tagName !== 'LI') return false;
    const list = li.parentElement;
    if (!list) return false;
    let nested = [...prev.children].reverse().find((ch) => ch.tagName === 'UL' || ch.tagName === 'OL');
    if (!nested) {
      nested = document.createElement(list.tagName);
      if (list.className) nested.className = list.className;
      prev.appendChild(nested);
    }
    nested.appendChild(li);
    return true;
  }
  function outdentListItem(li) {
    const list = li.parentElement;
    if (!list) return false;
    const parentLi = list.parentElement;
    if (!parentLi || parentLi.tagName !== 'LI') return false;
    const outerList = parentLi.parentElement;
    if (!outerList) return false;
    outerList.insertBefore(li, parentLi.nextSibling);
    if (!list.children.length) list.remove();
    return true;
  }
  function exitEmptyListItem(li) {
    const list = li.parentElement;
    if (!list) return null;
    const p = document.createElement('p');
    p.innerHTML = '<br>';
    const prev = li.previousElementSibling;
    const next = li.nextElementSibling;
    if (!prev && !next) {
      list.replaceWith(p);
    } else if (!prev) {
      li.remove();
      list.before(p);
    } else if (!next) {
      li.remove();
      list.after(p);
    } else {
      const newList = list.cloneNode(false);
      let n = next;
      while (n) {
        const nextN = n.nextElementSibling;
        if (n.tagName === 'LI') newList.appendChild(n);
        n = nextN;
      }
      li.remove();
      list.after(p, newList);
    }
    placeCaret(p, true);
    return p;
  }
  function listItemToParagraph(li) {
    const list = li.parentElement;
    if (!list) return null;
    const prev = li.previousElementSibling;
    const next = li.nextElementSibling;
    const p = document.createElement('p');
    const nestedLists = [];
    // Move content into a paragraph, but promote nested lists out of it
    // (a <ul> inside <p> is invalid and renders as an extra blank line).
    for (const child of [...li.childNodes]) {
      if (child.nodeType === 1 && (child.tagName === 'UL' || child.tagName === 'OL')) {
        nestedLists.push(child);
      } else {
        p.appendChild(child);
      }
    }
    cleanChecklistLi(p);
    if (!p.textContent.trim() && !p.querySelector('img, br, hr')) p.innerHTML = '<br>';
    if (!prev && !next) {
      list.replaceWith(p, ...nestedLists);
    } else if (!prev) {
      li.remove();
      list.before(p, ...nestedLists);
    } else if (!next) {
      li.remove();
      list.after(p, ...nestedLists);
    } else {
      const newList = list.cloneNode(false);
      let n = next;
      while (n) {
        const nextN = n.nextElementSibling;
        if (n.tagName === 'LI') newList.appendChild(n);
        n = nextN;
      }
      li.remove();
      list.after(p, ...nestedLists, newList);
    }
    return p;
  }
  function handleListIndent(li, outdent) {
    const offsets = captureSelectionOffsets(li);
    ensureHistoryBase();
    let root = li;
    let changed = false;
    if (outdent) {
      changed = outdentListItem(li);
      if (!changed) {
        const p = listItemToParagraph(li);
        if (p) { changed = true; root = p; }
      }
    } else {
      changed = indentListItem(li);
    }
    if (!changed) return;
    setHtml(currentHtml());
    if (offsets) setSelectionOffsets(offsets, root);
    else saveSel();
    commitHistory();
    updateBlockLabel();
  }
  function handleCodeTab(pre, outdent) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !selValid(sel.getRangeAt(0))) return;
    if (!outdent) {
      ensureHistoryBase();
      document.execCommand('insertText', false, '  ');
      setHtml(currentHtml());
      commitHistory();
      return;
    }
    const r = sel.getRangeAt(0);
    if (!r.collapsed || r.startContainer.nodeType !== 3) return;
    const node = r.startContainer;
    const text = node.textContent;
    const lineStart = text.lastIndexOf('\n', r.startOffset - 1) + 1;
    const match = /^ {1,2}/.exec(text.slice(lineStart));
    if (!match) return;
    ensureHistoryBase();
    const newText = text.slice(0, lineStart) + text.slice(lineStart + match[0].length);
    const newOffset = Math.max(lineStart, r.startOffset - match[0].length);
    node.textContent = newText;
    const nr = document.createRange();
    nr.setStart(node, newOffset);
    nr.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nr);
    setHtml(currentHtml());
    commitHistory();
  }

  function applyBlock(id) {
    if (readOnly) return;
    const inTableCell = !!selectedTableCellFromSelection();
    if (id === 'table') {
      ed.focus();
      restoreSel();
      showTablePicker();
      return;
    }
    if (id === 'math' || id === 'mathblock') {
      if (id === 'mathblock' && inTableCell) return;
      ed.focus();
      restoreSel();
      ensureHistoryBase();
      insertMathNode(id === 'mathblock');
      return;
    }
    if (id === 'calloutInfo' || id === 'calloutWarn' || id === 'calloutDecision') {
      if (inTableCell) return;
      ed.focus();
      restoreSel();
      ensureHistoryBase();
      insertCallout(id === 'calloutWarn' ? 'warning' : id === 'calloutDecision' ? 'decision' : 'info');
      return;
    }
    if (inTableCell && ['p', 'h1', 'h2', 'h3', 'quote', 'code', 'ul', 'ol', 'check', 'hr'].includes(id)) return;
    ensureHistoryBase();
    try {
    ed.focus();
    restoreSel();
    if (id === 'link') { saveSel(); openLinkForSelection(); return; }
    if (id === 'image') { pickImage(); return; }
    if (id === 'screenshot') { startScreenshot(); return; }

    let block = currentBlock();
    const blockCmds = ['p', 'h1', 'h2', 'h3', 'quote', 'code', 'ul', 'ol', 'check', 'hr'];
    if (blockCmds.includes(id)) {
      const empty = !ed.textContent.trim() && !ed.querySelector('img, hr, ul, ol, pre, blockquote, h1, h2, h3, h4, h5, h6, p');
      if (!block && empty) {
        ed.innerHTML = '';
        if (id === 'hr') {
          const hr = document.createElement('hr');
          const p = document.createElement('p'); p.innerHTML = '<br>';
          ed.append(hr, p);
          const r = document.createRange(); r.setStart(p, 0); r.collapse(true);
          const s = window.getSelection(); if (s) { s.removeAllRanges(); s.addRange(r); }
        } else if (id === 'check') {
          const ul = document.createElement('ul'); ul.className = 'checklist';
          const li = document.createElement('li'); li.innerHTML = '<br>'; ul.appendChild(li); ed.appendChild(ul);
          placeCaret(li, false);
        } else if (id === 'ul' || id === 'ol') {
          const list = document.createElement(id === 'ul' ? 'ul' : 'ol');
          const li = document.createElement('li'); li.innerHTML = '<br>'; list.appendChild(li); ed.appendChild(list);
          placeCaret(li, true);
        } else {
          const tag = id === 'quote' ? 'blockquote' : id === 'code' ? 'pre' : id;
          const el = document.createElement(tag); el.innerHTML = '<br>'; ed.appendChild(el); placeCaret(el, true);
        }
        setHtml(currentHtml());
        updateBlockLabel();
        updateCodeBar();
        return;
      }
    }

    if (id === 'p' || id === 'h1' || id === 'h2' || id === 'h3' || id === 'quote' || id === 'code') {
      const tag = id === 'quote' ? 'blockquote' : id === 'code' ? 'pre' : id;
      // Bare text directly inside the contenteditable root (Chrome does this
      // when the editor starts empty) is wrapped by formatBlock itself.
      const targetTag = block && (id === 'h1' || id === 'h2' || id === 'h3') && block.tagName === tag.toUpperCase() ? 'p' : tag;
      document.execCommand('formatBlock', false, targetTag);
      cleanupEmptyHeadings();
      setHtml(currentHtml());
      updateBlockLabel();
      updateCodeBar();
      return;
    }

    // Divider/checklist need a real block element to replace. Bare text gets
    // wrapped into a paragraph first; list commands let Chrome convert the
    // line directly (a p wrapper would make it emit invalid <p><ul>).
    if (!block && (id === 'check' || id === 'hr') &&
        (ed.textContent.trim() || ed.querySelector('img, hr, ul, ol, pre, blockquote'))) {
      document.execCommand('formatBlock', false, 'p');
      block = currentBlock();
    }
    if (!block && (id === 'ul' || id === 'ol')) {
      const offsets = captureSelectionOffsets();
      document.execCommand(id === 'ul' ? 'insertUnorderedList' : 'insertOrderedList');
      setHtml(currentHtml());
      if (offsets) setSelectionOffsets(offsets);
      updateBlockLabel();
      return;
    }
    if (!block) return;

    if (id === 'ul' || id === 'ol') {
      const liCtx = block.tagName === 'LI' ? block : (block.closest ? block.closest('li') : null);
      const listCtx = liCtx ? liCtx.parentElement : null;
      const isUl = listCtx && listCtx.tagName === 'UL' && !listCtx.classList.contains('checklist');
      const isOl = listCtx && listCtx.tagName === 'OL';
      const isChecklist = listCtx && listCtx.tagName === 'UL' && listCtx.classList.contains('checklist');
      if (id === 'ul' && isUl) {
        replaceListWithParagraphs(listCtx); // toggle off
      } else if (id === 'ol' && isOl) {
        replaceListWithParagraphs(listCtx); // toggle off
      } else if (id === 'ul' && (isOl || isChecklist)) {
        convertListType(listCtx, 'ul', false);
      } else if (id === 'ol' && (isUl || isChecklist)) {
        convertListType(listCtx, 'ol', false);
      } else {
        const cmd = id === 'ul' ? 'insertUnorderedList' : 'insertOrderedList';
        const offsets = captureSelectionOffsets();
        if (block.tagName !== 'LI' && block.tagName !== 'DIV') {
          document.execCommand('formatBlock', false, 'div');
        }
        document.execCommand(cmd);
        if (offsets) setSelectionOffsets(offsets);
      }
    } else if (id === 'check') {
      const liCtx = block.tagName === 'LI' ? block : (block.closest ? block.closest('li') : null);
      const listCtx = liCtx ? liCtx.parentElement : null;
      const isChecklist = listCtx && listCtx.tagName === 'UL' && listCtx.classList.contains('checklist');
      if (isChecklist) replaceListWithParagraphs(listCtx); // toggle off
      else makeChecklist(block);
    } else if (id === 'hr') {
      makeHr(block);
    }
    setHtml(currentHtml());
    updateBlockLabel();
    } finally {
      commitHistory();
    }
  }

  /* ---------- Link / image / screenshot actions ---------- */
  function closeLinkPop(restore = false) {
    const old = wrap.querySelector('.link-pop');
    if (old) old.remove();
    if (restore) { try { ed.focus({ preventScroll: true }); } catch { ed.focus(); } restoreSel(true); }
  }
  function selectedText() {
    const s = window.getSelection();
    if (!s || !s.rangeCount || s.isCollapsed || !selValid(s.getRangeAt(0))) return '';
    return String(s.toString() || '').trim();
  }
  function looksLikeUrl(text) {
    if (!text || /\s/.test(text)) return false;
    if (/^https?:\/\//i.test(text)) return true;
    return /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+([\/:?#].*)?$/i.test(text);
  }
  function normalizeUrl(url) {
    url = String(url || '').trim();
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    return url;
  }
  function openLinkForSelection() {
    saveSel();
    const s = window.getSelection();
    let node = s && s.rangeCount ? s.anchorNode : null;
    if (node && node.nodeType === 3) node = node.parentElement;
    const a = node && node.closest ? node.closest('a') : null;
    const prefill = a && ed.contains(a) ? (a.getAttribute('href') || '') : '';
    openLinkBar(prefill);
  }
  function applyLinkUrl(url) {
    url = normalizeUrl(url);
    ensureHistoryBase();
    try { ed.focus({ preventScroll: true }); } catch { ed.focus(); }
    restoreSel(true);
    const s = window.getSelection();
    const selEl = s && s.rangeCount ? (s.anchorNode.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode) : null;
    const existingA = selEl && selEl.closest ? selEl.closest('a') : null;
    if (existingA && ed.contains(existingA)) {
      existingA.setAttribute('href', url);
      existingA.setAttribute('target', '_blank');
      existingA.setAttribute('rel', 'noopener');
    } else if (s && !s.isCollapsed && selValid(s.getRangeAt(0))) {
      document.execCommand('createLink', false, url); // Markierung wird verlinkt
    } else {
      document.execCommand('insertHTML', false, `<a href="${escAttr(url)}" target="_blank" rel="noopener">${escAttr(url)}</a>`);
    }
    setHtml(currentHtml());
    commitHistory();
    updateBubble();
    updateBlockLabel();
  }
  function closeAltPop() {
    const old = wrap.querySelector('.alt-pop');
    if (old) old.remove();
  }
  function openAltBar(img) {
    closeAltPop();
    closeMathPop();
    closeLinkPop(false);
    const pop = document.createElement('div');
    pop.className = 'link-pop alt-pop';
    pop.innerHTML = `<input type="text" placeholder="${tr('Alt-Text')}" aria-label="${tr('Alt-Text')}"><button type="button" class="ok">${tr('Übernehmen')}</button><button type="button" class="cancel" aria-label="${tr('Abbrechen')}">×</button>`;
    wrap.appendChild(pop);
    ensurePositioned();
    const wr = wrap.getBoundingClientRect();
    const ir = img.getBoundingClientRect();
    const pw = Math.min(360, wr.width - 16);
    pop.style.width = pw + 'px';
    let left = ir.left - wr.left;
    if (left + pw > wr.width - 8) left = wr.width - pw - 8;
    if (left < 8) left = 8;
    let top = ir.bottom - wr.top + 8;
    if (top + 48 > wr.height - 8) top = ir.top - wr.top - 48;
    pop.style.left = left + 'px';
    pop.style.top = Math.max(8, top) + 'px';
    const input = pop.querySelector('input');
    input.value = img.getAttribute('alt') || '';
    pop.addEventListener('mousedown', (e) => { if (e.target !== input) e.preventDefault(); });
    input.focus({ preventScroll: true });
    input.select();
    const close = (focusEditor = false) => {
      if (pop.isConnected) pop.remove();
      document.removeEventListener('mousedown', onDocDown, true);
      if (focusEditor) { try { ed.focus({ preventScroll: true }); } catch { ed.focus(); } }
    };
    const apply = () => {
      const val = input.value.trim();
      ensureHistoryBase();
      if (val) img.setAttribute('alt', val); else img.removeAttribute('alt');
      close(true);
      setHtml(currentHtml());
      commitHistory();
      if (img.isConnected) selectImg(img);
    };
    const onDocDown = (e) => {
      if (!pop.isConnected) { document.removeEventListener('mousedown', onDocDown, true); return; }
      if (pop.contains(e.target)) return;
      close();
    };
    pop.querySelector('.ok').onclick = apply;
    pop.querySelector('.cancel').onclick = () => close(true);
    input.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); apply(); }
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
    };
    document.addEventListener('mousedown', onDocDown, true);
  }
  function openLinkBar(prefill = '') {
    closeAltPop();
    closeMathPop();
    closeLinkPop(false);
    const pop = document.createElement('div');
    pop.className = 'link-pop';
    pop.innerHTML = `<input type="text" placeholder="${tr('URL (https://…)')}" aria-label="${tr('Link-URL')}"><button type="button" class="ok">${tr('Einfügen')}</button><button type="button" class="cancel" aria-label="${tr('Abbrechen')}">×</button>`;
    wrap.appendChild(pop);
    ensurePositioned();

    // Position near saved selection (fallback: near bubble / top of editor).
    let rect = null;
    if (selValid(savedRange)) {
      rect = savedRange.getBoundingClientRect();
    }
    if ((!rect || (rect.width === 0 && rect.height === 0 && rect.top === 0)) && !bubbleEl.hidden) {
      rect = bubbleEl.getBoundingClientRect();
    }
    const wr = wrap.getBoundingClientRect();
    pop.style.left = '8px';
    pop.style.top = '8px';
    if (rect) {
      const pw = Math.min(360, wr.width - 16);
      pop.style.width = pw + 'px';
      let left = rect.left - wr.left;
      let top = rect.bottom - wr.top + 8;
      if (left + pw > wr.width - 8) left = wr.width - pw - 8;
      if (left < 8) left = 8;
      if (top + 44 > wr.height - 8) top = rect.top - wr.top - 44;
      pop.style.left = left + 'px';
      pop.style.top = Math.max(8, top) + 'px';
    } else {
      pop.style.left = '8px';
      pop.style.top = '8px';
    }

    const input = pop.querySelector('input');
    if (prefill) input.value = prefill;
    // Keep selection stable while interacting with popover.
    pop.addEventListener('mousedown', (e) => { if (e.target !== input) e.preventDefault(); });
    input.focus({ preventScroll: true });
    if (prefill) input.select();

    const close = (restore = false) => {
      if (!pop.isConnected) return;
      pop.remove();
      document.removeEventListener('mousedown', onDocDown, true);
      if (restore) { try { ed.focus({ preventScroll: true }); } catch { ed.focus(); } restoreSel(true); }
    };
    const apply = () => {
      let url = input.value.trim();
      if (!url) { close(true); return; }
      close(false);
      applyLinkUrl(url);
    };
    const onDocDown = (e) => {
      if (!pop.isConnected) { document.removeEventListener('mousedown', onDocDown, true); return; }
      if (pop.contains(e.target)) return;
      close(true);
    };
    pop.querySelector('.ok').onclick = apply;
    pop.querySelector('.cancel').onclick = () => { close(true); };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); apply(); }
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
    };
    document.addEventListener('mousedown', onDocDown, true);
  }

  /* ---------- Math popover & typed shortcuts ---------- */
  let mathPopAbort = null;
  let mathPopTarget = null;
  function closeMathPop(restoreFocus = false, keepEl = null) {
    const old = wrap.querySelector('.math-pop');
    if (old) old.remove();
    if (mathPopAbort) { try { mathPopAbort.abort(); } catch {} mathPopAbort = null; }
    mathPopTarget = null;
    // Drop stale empty placeholders when a formula editor closes/opens elsewhere.
    for (const n of [...ed.querySelectorAll(MATH_SELECTOR)]) {
      if (n !== keepEl && !(n.getAttribute('data-tex') || '').trim()) {
        if (n.isConnected) n.remove();
      }
    }
    if (restoreFocus) { try { ed.focus({ preventScroll: true }); } catch { ed.focus(); } }
  }

  function caretAfterNode(node) {
    if (!node || !node.isConnected) { ed.focus(); return; }
    ed.focus();
    if (node.getAttribute('data-math') === 'block') {
      let next = node.nextElementSibling;
      if (!next) {
        next = document.createElement('p');
        next.innerHTML = '<br>';
        node.parentNode.insertBefore(next, node.nextSibling);
      }
      if (next && next.tagName === 'P') {
        const r = document.createRange();
        r.selectNodeContents(next);
        r.collapse(true);
        const s = window.getSelection();
        if (s) { s.removeAllRanges(); s.addRange(r); saveSel(); }
        return;
      }
    }
    const r = document.createRange();
    try { r.setStartAfter(node); r.collapse(true); } catch { return; }
    const s = window.getSelection();
    if (s) { s.removeAllRanges(); s.addRange(r); saveSel(); }
  }

  function insertMathNode(display) {
    if (readOnly) return null;
    ed.focus();
    restoreSel();
    ensureCaret();
    const sel = window.getSelection();
    const range = sel && sel.rangeCount && selValid(sel.getRangeAt(0)) ? sel.getRangeAt(0).cloneRange() : null;
    const node = document.createElement(display ? 'div' : 'span');
    node.setAttribute('data-math', display ? 'block' : 'inline');
    node.setAttribute('data-tex', '');

    if (display) {
      let top = null;
      if (range) {
        let n = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
        while (n && n.parentElement && n.parentElement !== ed) n = n.parentElement;
        if (n && n.parentElement === ed) top = n;
      }
      if (top) {
        const isEmptyPara = !top.textContent.trim() && !top.querySelector('img, hr, svg, [data-math]') &&
          (top.tagName === 'P' || top.tagName === 'DIV');
        if (isEmptyPara) top.replaceWith(node);
        else top.parentNode.insertBefore(node, top.nextSibling);
      } else {
        ed.appendChild(node);
      }
      if (!node.nextElementSibling || node.nextElementSibling.getAttribute('data-math') === 'block') {
        const p = document.createElement('p');
        p.innerHTML = '<br>';
        node.parentNode.insertBefore(p, node.nextSibling);
      }
    } else if (range) {
      let n = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
      const blocked = n && n.closest && (n.closest('pre') || n.closest('code') || n.closest(MATH_SELECTOR));
      if (blocked) {
        const p = document.createElement('p');
        p.appendChild(node);
        const top = n.closest('pre, blockquote, p, h1, h2, h3');
        if (top && top.parentElement === ed) top.parentNode.insertBefore(p, top.nextSibling);
        else if (top && top.closest('li')) top.closest('li').after(p);
        else ed.appendChild(p);
      } else {
        if (!range.collapsed) range.deleteContents();
        range.insertNode(node);
      }
    } else {
      let p = ed.querySelector('p:last-of-type');
      if (!p) { p = document.createElement('p'); ed.appendChild(p); }
      p.appendChild(node);
    }
    hydrateMathNode(node);
    setHtml(currentHtml());
    saveSel();
    openMathBar(node, { isNew: true });
    return node;
  }

  function applyMathValue(el, display, tex, { isNew = false } = {}) {
    if (!el || !el.isConnected) return null;
    if (!isNew) ensureHistoryBase();
    if (!tex) {
      el.remove();
      setHtml(currentHtml());
      if (!isNew) commitHistory();
      updateBlockLabel();
      return null;
    }
    const currentDisplay = el.getAttribute('data-math') === 'block';
    let target = el;
    if (display !== currentDisplay) {
      const replacement = document.createElement(display ? 'div' : 'span');
      replacement.setAttribute('data-math', display ? 'block' : 'inline');
      replacement.setAttribute('data-tex', tex);
      replacement.textContent = tex;
      if (display) {
        let top = el;
        while (top && top.parentElement && top.parentElement !== ed) top = top.parentElement;
        if (top && top.parentElement === ed) {
          const onlyMath = top.tagName === 'P' && top.firstElementChild === el && top.children.length === 1 &&
            [...top.childNodes].every((n) => n === el || (n.nodeType === 3 && !n.textContent.trim()));
          if (onlyMath) {
            top.replaceWith(replacement);
          } else {
            el.remove();
            if (top.tagName === 'P' && !top.querySelector('img, br, hr, [data-math]') && !top.textContent.trim()) top.innerHTML = '<br>';
            top.parentNode.insertBefore(replacement, top.nextSibling);
          }
          if (!replacement.nextElementSibling || replacement.nextElementSibling.getAttribute('data-math') === 'block') {
            const p = document.createElement('p');
            p.innerHTML = '<br>';
            replacement.parentNode.insertBefore(p, replacement.nextSibling);
          }
        } else {
          el.replaceWith(replacement);
        }
        target = replacement;
      } else {
        const p = document.createElement('p');
        p.appendChild(replacement);
        el.replaceWith(p);
        target = replacement;
      }
    } else {
      el.setAttribute('data-tex', tex);
      el.textContent = tex;
    }
    target.setAttribute('data-math', display ? 'block' : 'inline');
    target.setAttribute('data-tex', tex);
    hydrateMathNode(target);
    setHtml(currentHtml());
    commitHistory();
    updateBlockLabel();
    return target;
  }

  function openMathBar(el, { isNew = false } = {}) {
    if (!el || !el.isConnected) return;
    closeMathPop(false, el);
    closeAltPop();
    closeLinkPop(false);
    closeMenu();
    const initialDisplay = el.getAttribute('data-math') === 'block';
    let display = initialDisplay;
    const originalTex = el.getAttribute('data-tex') || '';
    const pop = document.createElement('div');
    pop.className = 'link-pop math-pop';
    pop.dataset.testid = 'math-pop';
    pop.innerHTML = `
      <div class="math-pop-head">
        <button type="button" class="math-toggle" data-math-toggle title="${tr('Zwischen Inline und Block wechseln')}">${initialDisplay ? tr('Block') : tr('Inline')}</button>
        <button type="button" class="ok" data-math-apply>${tr('Übernehmen')}</button>
        <button type="button" class="cancel" data-math-cancel aria-label="${tr('Abbrechen')}">×</button>
      </div>
      <textarea class="math-input" rows="2" spellcheck="false" placeholder="${tr('LaTeX-Formel')}" aria-label="${tr('Formel')}"></textarea>
      <div class="math-preview" data-math-preview aria-live="polite"></div>
      <div class="math-error-msg" data-math-error role="alert" hidden></div>
    `;
    wrap.appendChild(pop);
    mathPopTarget = el;
    ensurePositioned();
    const wr = wrap.getBoundingClientRect();
    const ir = el.getBoundingClientRect();
    const pw = Math.min(460, Math.max(260, wr.width - 16));
    pop.style.width = pw + 'px';
    let left = ir.left - wr.left;
    if (left + pw > wr.width - 8) left = wr.width - pw - 8;
    if (left < 8) left = 8;
    pop.style.left = left + 'px';
    const ph = pop.offsetHeight || 160;
    let top = ir.bottom - wr.top + 8;
    if (top + ph > wr.height - 8) top = ir.top - wr.top - ph - 8;
    pop.style.top = Math.max(8, top) + 'px';

    const input = pop.querySelector('.math-input');
    const preview = pop.querySelector('[data-math-preview]');
    const errorEl = pop.querySelector('[data-math-error]');
    const toggleBtn = pop.querySelector('[data-math-toggle]');
    const ac = new AbortController();
    mathPopAbort = ac;
    input.value = originalTex;

    const autosize = () => {
      input.style.height = 'auto';
      input.style.height = Math.min(180, Math.max(38, input.scrollHeight || 38)) + 'px';
    };
    const renderPreview = () => {
      const tex = input.value.trim();
      errorEl.hidden = true;
      errorEl.textContent = '';
      preview.classList.remove('math-preview-error');
      if (!tex) {
        preview.textContent = '';
        preview.classList.remove('math-error');
        return;
      }
      const paint = (katex) => {
        if (!pop.isConnected) return;
        try {
          katex.render(tex, preview, katexOptions(display));
          preview.classList.remove('math-preview-error');
          preview.classList.remove('math-error');
          errorEl.hidden = true;
          errorEl.textContent = '';
        } catch (err) {
          preview.textContent = tex;
          preview.classList.add('math-preview-error');
          errorEl.hidden = false;
          errorEl.textContent = tr('Ungültige Formel') + ': ' + String((err && err.message) || '');
        }
      };
      if (window.katex && typeof window.katex.render === 'function') paint(window.katex);
      else { preview.textContent = tex; loadKatex().then(paint).catch(() => {}); }
    };

    const finish = (restoreFocus) => {
      if (pop.isConnected) pop.remove();
      try { ac.abort(); } catch {}
      if (mathPopAbort === ac) { mathPopAbort = null; mathPopTarget = null; }
      if (restoreFocus) { try { ed.focus({ preventScroll: true }); } catch { ed.focus(); } }
    };
    const cancel = (restoreFocus = true) => {
      finish(restoreFocus);
      if (isNew && el.isConnected) {
        el.remove();
        if (!ed.querySelector('p, h1, h2, h3, div, ul, ol, pre, blockquote, hr, img, [data-math]')) {
          ed.innerHTML = EMPTY_HTML;
          placeCaretAtEnd(ed);
        }
        setHtml(currentHtml());
        updateBlockLabel();
      }
    };
    const apply = () => {
      const tex = input.value.replace(/\r\n?/g, '\n').trim();
      finish(true);
      if (!el.isConnected) return;
      const target = applyMathValue(el, display, tex, { isNew });
      if (target) caretAfterNode(target);
    };

    pop.addEventListener('mousedown', (e) => { if (e.target !== input) e.preventDefault(); });
    input.addEventListener('input', () => { autosize(); renderPreview(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(true); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); apply(); }
      else if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !display) { e.preventDefault(); apply(); }
    });
    toggleBtn.addEventListener('click', () => {
      display = !display;
      toggleBtn.textContent = display ? tr('Block') : tr('Inline');
      renderPreview();
    });
    pop.querySelector('[data-math-apply]').addEventListener('click', apply);
    pop.querySelector('[data-math-cancel]').addEventListener('click', () => cancel(true));
    const onDocDown = (e) => {
      if (!pop.isConnected) return;
      if (pop.contains(e.target) || el.contains(e.target)) return;
      cancel(false);
    };
    document.addEventListener('mousedown', onDocDown, { capture: true, signal: ac.signal });

    autosize();
    renderPreview();
    input.focus({ preventScroll: true });
    if (originalTex) input.select();
  }

  function replaceTextRangeWithMath(node, start, end, tex) {
    ensureHistoryBase();
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const math = document.createElement('span');
    math.setAttribute('data-math', 'inline');
    math.setAttribute('data-tex', tex);
    math.textContent = tex;
    range.deleteContents();
    range.insertNode(math);
    hydrateMathNode(math);
    const nr = document.createRange();
    nr.setStartAfter(math);
    nr.collapse(true);
    const s = window.getSelection();
    if (s) { s.removeAllRanges(); s.addRange(nr); }
    saveSel();
    setHtml(currentHtml());
    commitHistory();
    updateBlockLabel();
  }

  function convertBlockToMath(block, tex) {
    ensureHistoryBase();
    const node = document.createElement('div');
    node.setAttribute('data-math', 'block');
    node.setAttribute('data-tex', tex);
    node.textContent = tex;
    block.replaceWith(node);
    const p = document.createElement('p');
    p.innerHTML = '<br>';
    node.parentNode.insertBefore(p, node.nextSibling);
    hydrateMathNode(node);
    setHtml(currentHtml());
    commitHistory();
    placeCaret(p, true);
    saveSel();
    updateBlockLabel();
  }

  function startEmptyBlockMath(block) {
    ensureHistoryBase();
    const node = document.createElement('div');
    node.setAttribute('data-math', 'block');
    node.setAttribute('data-tex', '');
    block.replaceWith(node);
    if (!node.nextElementSibling) {
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      node.parentNode.insertBefore(p, node.nextSibling);
    }
    hydrateMathNode(node);
    setHtml(currentHtml());
    openMathBar(node, { isNew: true });
  }

  /** Converts freshly typed $…$, \(…\), $$…$$ or \[…\] into math nodes. */
  function maybeConvertMathTyping() {
    if (readOnly) return false;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed || !selValid(sel.getRangeAt(0))) return false;
    const r = sel.getRangeAt(0);
    if (r.startContainer.nodeType !== 3) return false;
    const node = r.startContainer;
    const offset = r.startOffset;
    const parent = node.parentElement;
    if (!parent || !ed.contains(node)) return false;
    if (parent.closest('pre, code, ' + MATH_SELECTOR)) return false;

    const block = currentBlock();
    if (block && block.parentElement === ed && block.tagName !== 'PRE') {
      const full = block.textContent;
      const bm = full.match(/^\$\$([\s\S]+)\$\$$/) || full.match(/^\\\[([\s\S]+)\\\]$/);
      if (bm && bm[1].trim()) {
        convertBlockToMath(block, bm[1].trim());
        return true;
      }
    }

    const before = node.textContent.slice(0, offset);
    // \( ... \)
    if (before.endsWith('\\)')) {
      const open = before.lastIndexOf('\\(');
      if (open >= 0 && before.length - 2 > open + 2) {
        const tex = before.slice(open + 2, before.length - 2).trim();
        if (tex) {
          replaceTextRangeWithMath(node, open, offset, tex);
          return true;
        }
      }
    }
    // $ ... $
    if (before.endsWith('$') && !before.endsWith('$$')) {
      const m = before.match(/(^|[^\\$])\$([^$\n]+)\$$/);
      if (m) {
        const inner = m[2];
        if (inner && !/^\s|\s$/.test(inner) && inner.length <= 4096) {
          const open = m.index + m[1].length;
          replaceTextRangeWithMath(node, open, offset, inner.trim());
          return true;
        }
      }
    }
    return false;
  }

  function neighborMathFromCaret(range, dir) {
    const neighborFrom = (parent, idx, direction) => {
      let i = direction > 0 ? idx : idx - 1;
      while (i >= 0 && i < parent.childNodes.length) {
        const node = parent.childNodes[i];
        if (node.nodeType === 3) {
          if (node.textContent.length > 0) return null;
          i += direction > 0 ? 1 : -1;
          continue;
        }
        if (node.nodeType !== 1) { i += direction > 0 ? 1 : -1; continue; }
        if (isMathEl(node)) return node;
        if (node.tagName === 'BR') return null;
        // Inline wrapper that contains only one formula (e.g. strong > math).
        const mathKids = node.querySelectorAll ? [...node.querySelectorAll(MATH_SELECTOR)] : [];
        if (mathKids.length === 1 && !node.textContent.replace(mathKids[0].getAttribute('data-tex') || '', '').trim()) {
          return mathKids[0];
        }
        return null;
      }
      if (parent && parent !== ed && parent.nodeType === 1) {
        const grand = parent.parentNode;
        if (!grand) return null;
        const pIdx = [...grand.childNodes].indexOf(parent);
        return neighborFrom(grand, direction > 0 ? pIdx + 1 : pIdx, direction);
      }
      return null;
    };
    let container = range.startContainer;
    const offset = range.startOffset;
    if (container.nodeType === 3) {
      const text = container.textContent;
      if (dir < 0 && offset > 0) return null;
      if (dir > 0 && offset < text.length) return null;
      const parent = container.parentNode;
      if (!parent) return null;
      const idx = [...parent.childNodes].indexOf(container);
      return neighborFrom(parent, dir > 0 ? idx + 1 : idx, dir);
    }
    if (container.nodeType === 1) {
      return neighborFrom(container, offset, dir);
    }
    return null;
  }

  function removeMathNodeAt(node) {
    if (!node || !node.isConnected) return;
    ensureHistoryBase();
    const parent = node.parentNode;
    const blockMode = node.getAttribute('data-math') === 'block';
    const next = node.nextSibling;
    const prev = node.previousSibling;
    node.remove();
    if (!parent || !parent.isConnected) return;
    if (!ed.firstChild) ed.innerHTML = EMPTY_HTML;
    const emptied = parent.tagName === 'P' && !parent.childNodes.length;
    if (emptied) parent.innerHTML = '<br>';
    const r = document.createRange();
    if (emptied) {
      r.selectNodeContents(parent); r.collapse(true);
    } else if (next && next.isConnected) {
      r.setStartBefore(next); r.collapse(true);
    } else if (blockMode && prev && prev.isConnected && prev.nodeType === 1) {
      r.selectNodeContents(prev); r.collapse(false);
    } else if (parent === ed && blockMode) {
      let fallback = ed.querySelector(':scope > p');
      if (!fallback) {
        fallback = document.createElement('p'); fallback.innerHTML = '<br>';
        ed.appendChild(fallback);
      }
      r.selectNodeContents(fallback); r.collapse(false);
    } else {
      r.selectNodeContents(parent); r.collapse(false);
    }
    const s = window.getSelection();
    if (s) { s.removeAllRanges(); s.addRange(r); }
    saveSel();
    setHtml(currentHtml());
    commitHistory();
    updateBlockLabel();
  }

  function caretAcrossBlockMath(math, dir) {
    let sib = dir < 0 ? math.previousElementSibling : math.nextElementSibling;
    while (sib && isMathEl(sib)) {
      sib = dir < 0 ? sib.previousElementSibling : sib.nextElementSibling;
    }
    if (!sib) {
      if (dir > 0) {
        sib = document.createElement('p');
        sib.innerHTML = '<br>';
        math.parentNode.insertBefore(sib, math.nextSibling);
      } else return;
    }
    const r = document.createRange();
    r.selectNodeContents(sib);
    r.collapse(dir < 0);
    const s = window.getSelection();
    if (s) { s.removeAllRanges(); s.addRange(r); }
    saveSel();
  }

  function setCaretBeforeOrAfter(node, after) {
    const r = document.createRange();
    try {
      if (after) r.setStartAfter(node); else r.setStartBefore(node);
      r.collapse(true);
    } catch { return; }
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(r);
    saveSel();
  }

  function plainTextWithMathFromFragment(wrapper) {
    const clone = wrapper.cloneNode(true);
    for (const el of clone.querySelectorAll(MATH_SELECTOR)) {
      const tex = el.getAttribute('data-tex') || el.textContent || '';
      const display = el.getAttribute('data-math') === 'block';
      el.replaceWith(document.createTextNode(display ? `$$${tex}$$` : `$${tex}$`));
    }
    return clone.textContent || '';
  }

  function textHasMathSyntax(text) {
    const src = String(text || '');
    if (/\$\$[\s\S]+?\$\$/.test(src)) return true;
    if (/\\\[[\s\S]+?\\\]/.test(src)) return true;
    if (/\\\([\s\S]+?\\\)/.test(src)) return true;
    return /(?:^|[^\\$])\$(?!\$)([^\s$](?:[^$\n]*[^\s$])?)\$(?![0-9$])/.test(src);
  }

  function plainTextToMathHtml(text) {
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const src = String(text || '').replace(/\r\n?/g, '\n');
    let out = '';
    let i = 0;
    const makeInline = (tex) => `<span data-math="inline" data-tex="${esc(tex)}">${esc(tex)}</span>`;
    while (i < src.length) {
      if (src.startsWith('\\(', i)) {
        const end = src.indexOf('\\)', i + 2);
        if (end > i + 2) {
          const tex = src.slice(i + 2, end).trim();
          if (tex) { out += makeInline(tex); i = end + 2; continue; }
        }
      }
      if (src[i] === '$' && src[i + 1] !== '$') {
        let j = i + 1;
        let close = -1;
        while (j < src.length) {
          if (src[j] === '\\') { j += 2; continue; }
          if (src[j] === '$') { close = j; break; }
          j++;
        }
        if (close > i + 1) {
          const inner = src.slice(i + 1, close);
          const next = src[close + 1] || '';
          if (inner && !/^\s|\s$/.test(inner) && !/[0-9]/.test(next)) {
            out += makeInline(inner);
            i = close + 1;
            continue;
          }
        }
      }
      if (src[i] === '\n') { out += '<br>'; i++; continue; }
      out += esc(src[i]);
      i++;
    }
    return out;
  }

  function insertPastedMathText(text) {
    ed.focus();
    restoreSel();
    ensureCaret();
    const sel = window.getSelection();
    const raw = String(text || '').replace(/\r\n?/g, '\n');
    const blockMatch = raw.trim().match(/^\$\$([\s\S]+)\$\$$/) || raw.trim().match(/^\\\[([\s\S]+)\\\]$/);
    if (blockMatch && blockMatch[1].trim()) {
      const node = document.createElement('div');
      node.setAttribute('data-math', 'block');
      node.setAttribute('data-tex', blockMatch[1].trim());
      node.textContent = blockMatch[1].trim();
      const range = sel && sel.rangeCount && selValid(sel.getRangeAt(0)) ? sel.getRangeAt(0) : null;
      let top = null;
      if (range) {
        let n = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
        while (n && n.parentElement && n.parentElement !== ed) n = n.parentElement;
        if (n && n.parentElement === ed) top = n;
      }
      if (top) {
        const isEmptyPara = !top.textContent.trim() && !top.querySelector('img, hr, svg, [data-math]') &&
          (top.tagName === 'P' || top.tagName === 'DIV');
        if (isEmptyPara) top.replaceWith(node); else top.parentNode.insertBefore(node, top.nextSibling);
      } else ed.appendChild(node);
      let next = node.nextElementSibling;
      if (!next || isMathEl(next)) {
        next = document.createElement('p'); next.innerHTML = '<br>';
        node.parentNode.insertBefore(next, node.nextSibling);
      }
      hydrateMathNode(node);
      if (next.tagName === 'P') placeCaret(next, true);
      saveSel();
      return;
    }
    document.execCommand('insertHTML', false, plainTextToMathHtml(raw));
    hydrateMath(ed);
    saveSel();
  }

  function pickImage() {
    const file = wrap.querySelector('input[type=file]');
    file.onchange = async () => {
      // Like paste/drop: insert the image into the editor at the saved cursor
      if (file.files[0]) await insertImageFile(file.files[0], (html) => { ensureHistoryBase(); restoreSel(true); document.execCommand('insertHTML', false, html); setHtml(currentHtml()); commitHistory(); }, getProjectId);
      file.value = '';
    };
    saveSel();
    file.click();
  }

  let shotBusy = false;
  async function startScreenshot() {
    if (shotBusy || shotPoll) return; // es läuft schon ein Warten auf einen Screenshot
    shotBusy = true;
    const insert = (html) => { ensureHistoryBase(); ed.focus(); restoreSel(true); document.execCommand('insertHTML', false, html); setHtml(currentHtml()); commitHistory(); };
    try {
      const before = await readClipboardShot();
      let launched = false;
      try { launched = !!(await window.electronBridge?.launchScreenshot?.()); } catch {}
      if (!launched) launched = launchScreenshotViaScheme(); // Browser-Fallback über URL-Schema
      const projectId = getProjectId ? getProjectId() : null;
      if (launched) {
        // Tool started: wait until a NEW image (different signature) lands in the clipboard
        await waitForShot((sig) => sig !== (before?.sig || ''), insert, 60000, projectId);
      } else if (before) {
        await uploadAndInsertShot(before, insert, projectId);
      } else {
        // No tool available and no image yet: wait until one appears (e.g. the user takes a screenshot now)
        await waitForShot(() => true, insert, 15000, projectId);
      }
    } finally {
      shotBusy = false;
    }
  }

  /* ---------- Menu (toolbar + slash) ---------- */
  let menuState = null;
  function buildMenuData(mode, query) {
    const q = (query || '').trim().toLowerCase();
    const groups = [];
    const items = [];
    for (const g of MENUS[mode] || []) {
      const matched = g.ids.map((id) => CMD[id]).filter((c) => {
        if (!q) return true;
        return c.label.toLowerCase().includes(q) || c.id.toLowerCase().includes(q) ||
          (c.aliases || []).some((a) => a.includes(q));
      });
      if (matched.length) {
        groups.push({ title: g.title, items: matched });
        items.push(...matched);
      }
    }
    return { groups, items };
  }
  function renderMenu() {
    if (!menuState) return;
    const st = menuState;
    menuEl.innerHTML = '';
    if (!st.items.length) {
      const empty = document.createElement('div');
      empty.className = 'menu-empty';
      empty.textContent = tr('Kein Befehl gefunden');
      menuEl.appendChild(empty);
      return;
    }
    let first = true;
    for (const g of st.groups) {
      if (!first) {
        const sep = document.createElement('div');
        sep.className = 'menu-sep';
        menuEl.appendChild(sep);
      }
      first = false;
      if (g.title) {
        const gt = document.createElement('div');
        gt.className = 'menu-group';
        gt.textContent = g.title;
        menuEl.appendChild(gt);
      }
      for (const cmd of g.items) {
        const idx = st.items.indexOf(cmd);
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'menu-item' + (idx === st.active ? ' active' : '');
        row.dataset.cmd = cmd.id;
        row.setAttribute('role', 'menuitem');
        const label = document.createElement('span');
        label.className = 'mi-label';
        label.textContent = cmd.label;
        row.appendChild(label);
        if (cmd.hint && cmd.id !== 'quote') {
          const hint = document.createElement('span');
          hint.className = 'mi-hint';
          hint.textContent = cmd.hint;
          row.appendChild(hint);
        }
        menuEl.appendChild(row);
      }
    }
  }
  function positionMenu(anchorRect) {
    ensurePositioned();
    const wr = wrap.getBoundingClientRect();
    const w = menuEl.offsetWidth || 244;
    const h = menuEl.offsetHeight || 200;
    let left = anchorRect.left - wr.left;
    let top = anchorRect.bottom - wr.top + 6;
    if (left + w > wr.width - 8) left = wr.width - w - 8;
    if (left < 8) left = 8;
    if (top + h > wr.height - 8 && anchorRect.top - wr.top - h - 6 > 8) top = anchorRect.top - wr.top - h - 6;
    menuEl.style.left = Math.max(8, left) + 'px';
    menuEl.style.top = Math.max(8, top) + 'px';
  }
  function openMenu(mode, anchorRect, query = '') {
    const data = buildMenuData(mode, query);
    menuState = { mode, query: query || '', groups: data.groups, items: data.items, active: 0, anchor: anchorRect };
    menuEl.hidden = false;
    renderMenu();
    positionMenu(anchorRect);
  }
  function closeMenu() {
    hideTablePicker();
    if (!menuState && menuEl.hidden) return;
    menuState = null;
    menuEl.hidden = true;
    for (const btn of toolbarEl.querySelectorAll('.tb-btn[data-menu]')) {
      btn.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    }
    updateBubble();
  }
  function rebuildSlashMenu(q, anchorRect) {
    if (!menuState) return;
    const data = buildMenuData('slash', q);
    const prevActive = menuState.items[menuState.active];
    const keepIdx = prevActive ? data.items.indexOf(prevActive) : -1;
    menuState.query = q;
    menuState.groups = data.groups;
    menuState.items = data.items;
    menuState.active = keepIdx >= 0 ? keepIdx : 0;
    menuState.anchor = anchorRect;
    renderMenu();
    positionMenu(anchorRect);
  }
  function executeMenu(cmd) {
    if (!cmd) return;
    const mode = menuState ? menuState.mode : null;
    closeMenu();
    if (mode === 'slash') {
      clearSlash(currentBlock());
    }
    if (cmd.id === 'clear') { clearFormatting(); return; }
    if (cmd.id === 'pasteDemo') { runDemoPaste(); return; }
    applyBlock(cmd.id);
  }

  /* ---------- Slash trigger ---------- */
  function updateSlash() {
    if (readOnly) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed || !selValid(sel.getRangeAt(0))) {
      if (menuState && menuState.mode === 'slash') closeMenu();
      return;
    }
    const r = sel.getRangeAt(0);
    if (r.startContainer.nodeType !== 3) {
      if (menuState && menuState.mode === 'slash') closeMenu();
      return;
    }
    const parentEl = r.startContainer.parentElement;
    if (!parentEl) { if (menuState && menuState.mode === 'slash') closeMenu(); return; }
    if (parentEl.closest && (parentEl.closest('pre') || parentEl.closest('li'))) {
      if (menuState && menuState.mode === 'slash') closeMenu();
      return;
    }
    let block = parentEl.closest ? parentEl.closest('p, h1, h2, h3, h4, h5, h6, blockquote, div') : null;
    if (block === ed) block = null;
    const direct = parentEl === ed;
    if (!block && !direct) {
      if (menuState && menuState.mode === 'slash') closeMenu();
      return;
    }
    const container = block || ed;
    const before = r.startContainer.textContent.slice(0, r.startOffset);
    const after = r.startContainer.textContent.slice(r.startOffset);
    const isSlash = !after && before.startsWith('/') && container.textContent.trim() === before;
    if (isSlash) {
      const q = before.slice(1);
      const rangeRect = r.getBoundingClientRect();
      let anchor = rangeRect;
      if (!rangeRect || (rangeRect.width === 0 && rangeRect.height === 0 && rangeRect.top === 0 && rangeRect.left === 0)) {
        const base = (block || ed).getBoundingClientRect();
        anchor = { left: base.left + 8, top: base.top + 8, right: base.left + 8, bottom: base.top + 28, width: 0, height: 20 };
      }
      if (menuState && menuState.mode === 'slash') rebuildSlashMenu(q, anchor);
      else {
        if (menuState) closeMenu();
        openMenu('slash', anchor, q);
      }
    } else if (menuState && menuState.mode === 'slash') {
      closeMenu();
    }
  }

  /* ---------- Bubble menu ---------- */
  function updateBubble() {
    if (readOnly || menuState) { bubbleEl.hidden = true; return; }
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed || !selValid(sel.getRangeAt(0)) || !ed.contains(sel.focusNode)) {
      bubbleEl.hidden = true;
      return;
    }
    const r = sel.getRangeAt(0);
    if (r.toString().trim() === '') { bubbleEl.hidden = true; return; }
    ensurePositioned();
    bubbleEl.hidden = false;
    const wr = wrap.getBoundingClientRect();
    const rect = r.getBoundingClientRect();
    const bw = bubbleEl.offsetWidth || 250;
    const bh = bubbleEl.offsetHeight || 36;
    let left = rect.left - wr.left + rect.width / 2 - bw / 2;
    let top = rect.top - wr.top - bh - 9;
    if (top < 8) top = rect.bottom - wr.top + 9;
    left = Math.max(8, Math.min(wr.width - bw - 8, left));
    bubbleEl.style.left = left + 'px';
    bubbleEl.style.top = Math.max(8, top) + 'px';
    const node = sel.anchorNode && sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
    for (const btn of bubbleEl.querySelectorAll('button[data-cmd]')) {
      const cmd = btn.dataset.cmd;
      let active = false;
      try {
        if (cmd === 'bold' || cmd === 'italic' || cmd === 'underline' || cmd === 'strikeThrough') {
          active = document.queryCommandState(cmd);
        } else if (cmd === 'code') {
          active = !!(node && node.closest && node.closest('code'));
        } else if (cmd === 'link') {
          active = !!(node && node.closest && node.closest('a'));
        }
      } catch {}
      btn.classList.toggle('active', active);
    }
  }
  function wrapSelection(tag, attrs) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return;
    const r = sel.getRangeAt(0);
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.appendChild(r.extractContents());
    r.insertNode(el);
    r.setStartAfter(el);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  function updateBlockLabel() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !selValid(sel.getRangeAt(0))) return;
    const block = currentBlock();
    let cat = 'text';
    if (block) {
      if (block.tagName === 'LI') cat = 'list';
      else if (block.tagName === 'PRE' || block.tagName === 'BLOCKQUOTE') cat = 'codeblock';
    }
    for (const btn of toolbarEl.querySelectorAll('.tb-btn[data-menu]')) {
      if (btn.dataset.menu === 'more') continue;
      btn.classList.toggle('current', btn.dataset.menu === cat);
    }
  }

  /* ---------- Wiring: toolbar, menus, bubble, paste bar, keyboard ---------- */
  const menuButtons = [...toolbarEl.querySelectorAll('.tb-btn[data-menu]')];
  for (const btn of menuButtons) {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      if (readOnly) return;
      const mode = btn.dataset.menu;
      if (menuState && menuState.mode === mode) { closeMenu(); return; }
      closeMenu();
      ensureCaret();
      restoreSel();
      btn.classList.add('open');
      btn.setAttribute('aria-expanded', 'true');
      openMenu(mode, btn.getBoundingClientRect(), '');
    });
  }

  menuEl.addEventListener('mousedown', (e) => e.preventDefault());
  menuEl.addEventListener('click', (e) => {
    const row = e.target.closest('.menu-item');
    if (!row || !row.dataset.cmd) return;
    executeMenu(CMD[row.dataset.cmd]);
  });

  bubbleEl.addEventListener('mousedown', (e) => e.preventDefault());
  function closestInline(node, tag) {
    const el = node && node.nodeType === 3 ? node.parentElement : node;
    const found = el && el.closest ? el.closest(tag) : null;
    return found && ed.contains(found) ? found : null;
  }
  function toggleInlineCode() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const anchorCode = closestInline(sel.anchorNode, 'code');
    const focusCode = closestInline(sel.focusNode, 'code');
    const existing = anchorCode && anchorCode === focusCode ? anchorCode : null;
    if (existing) {
      // Unwrap the whole code element but keep the selected text selected.
      const before = document.createRange();
      before.setStart(range.startContainer, range.startOffset);
      before.collapse(true);
      const startMarker = document.createComment('cs');
      const endMarker = document.createComment('ce');
      const rStart = range.cloneRange();
      const rEnd = range.cloneRange();
      rEnd.collapse(false);
      rEnd.insertNode(endMarker);
      rStart.collapse(true);
      rStart.insertNode(startMarker);
      unwrapElement(existing);
      const nr = document.createRange();
      nr.setStartAfter(startMarker);
      nr.setEndBefore(endMarker);
      sel.removeAllRanges();
      sel.addRange(nr);
      startMarker.remove();
      endMarker.remove();
      return;
    }

    // Remove any code tags fully inside the selection, then wrap in one <code>.
    const frag = range.extractContents();
    clearInlineFormattingWithin(frag, 'code');
    const code = document.createElement('code');
    code.appendChild(frag);
    range.insertNode(code);
    const nr = document.createRange();
    nr.selectNodeContents(code);
    sel.removeAllRanges();
    sel.addRange(nr);
  }
  function clearInlineFormattingWithin(root, selector) {
    if (!root || !root.querySelectorAll) return;
    for (const el of [...root.querySelectorAll(selector)]) {
      if (el.parentNode) unwrapElement(el);
    }
  }

  bubbleEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-cmd]');
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    ed.focus();
    restoreSel();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    if (cmd === 'clear') { clearFormatting(); return; }
    if (sel.isCollapsed) return;
    ensureHistoryBase();
    if (cmd === 'code') {
      toggleInlineCode();
    } else if (cmd === 'link') {
      const node = sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
      const existing = node && node.closest ? node.closest('a') : null;
      if (existing && ed.contains(existing)) {
        unwrapElement(existing);
      } else {
        saveSel();
        const txt = selectedText();
        if (looksLikeUrl(txt)) { applyLinkUrl(txt); }
        else { openLinkBar(''); }
        return;
      }
    } else {
      document.execCommand(cmd, false, null);
    }
    setHtml(currentHtml());
    commitHistory();
    updateBubble();
    updateBlockLabel();
  });

  pasteBarEl.addEventListener('mousedown', (e) => e.preventDefault());
  pasteBarEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-paste-close]')) { dismissPaste(); return; }
    const btn = e.target.closest('button[data-paste]');
    if (btn) {
      ensureHistoryBase();
      applyPasteMode(btn.dataset.paste);
    }
  });

  tableBarEl.addEventListener('mousedown', (e) => e.preventDefault());
  const closeBgMenu = () => {
    const menu = tableBarEl.querySelector('.table-bg-menu');
    const btn = tableBarEl.querySelector('.table-bg-btn');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
    tableBarEl.style.overflow = '';
  };
  tableBarEl.addEventListener('click', (e) => {
    const bgBtn = e.target.closest('button[data-table-bg]');
    if (bgBtn) {
      const ctx = tableContextFromSelection();
      if (!ctx || !ctx.cell || !ctx.cell.isConnected) { hideTableBar(); return; }
      ensureHistoryBase();
      const bg = bgBtn.dataset.tableBg || '';
      const selCells = selectedTableCells();
      const targets = selCells.length > 1 ? selCells : [ctx.cell];
      for (const cell of targets) {
        if (!bg) cell.removeAttribute('data-bg'); else cell.setAttribute('data-bg', bg);
      }
      closeBgMenu();
      setHtml(currentHtml());
      commitHistory();
      updateTableBar();
      return;
    }
    const actionBtn = e.target.closest('button[data-table-action]');
    if (!actionBtn) return;
    const action = actionBtn.dataset.tableAction;
    if (action === 'bg-menu') {
      const menu = tableBarEl.querySelector('.table-bg-menu');
      const expanded = actionBtn.getAttribute('aria-expanded') === 'true';
      if (menu && !expanded) {
        const cur = (tableContext && tableContext.cell && tableContext.cell.getAttribute('data-bg')) || '';
        menu.querySelectorAll('button[data-table-bg]').forEach((b) => {
          b.classList.toggle('active', (b.dataset.tableBg || '') === cur);
        });
      }
      if (menu) menu.hidden = expanded;
      actionBtn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      tableBarEl.style.overflow = expanded ? '' : 'visible';
      return;
    }
    closeBgMenu();
    runTableAction(action);
  });

  if (codeBarEl) {
    codeBarEl.addEventListener('mousedown', (e) => e.preventDefault());
    codeBarEl.addEventListener('click', (e) => {
      if (readOnly) return;
      const opt = e.target.closest('.code-lang-opt');
      if (opt) { chooseCodeLanguage(opt.dataset.codeLang || ''); return; }
      const btn = e.target.closest('.code-lang-btn');
      if (!btn) return;
      if (codeLangMenuEl && !codeLangMenuEl.hidden) hideCodeLangMenu();
      else openCodeLangMenu();
    });
    codeBarEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && codeLangMenuEl && !codeLangMenuEl.hidden) {
        e.preventDefault();
        hideCodeLangMenu();
        ed.focus();
        restoreSel(true);
      }
    });
  }

  ed.addEventListener('keydown', (e) => {
    if (readOnly) return;
    if (codeLangMenuEl && !codeLangMenuEl.hidden && e.key === 'Escape') {
      e.preventDefault();
      hideCodeLangMenu();
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if (mod && !e.altKey && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault();
      redo();
      return;
    }
    if (!menuState && !mod && !e.altKey && (e.key === 'Backspace' || e.key === 'Delete')) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && sel.isCollapsed && selValid(sel.getRangeAt(0))) {
        const math = neighborMathFromCaret(sel.getRangeAt(0), e.key === 'Backspace' ? -1 : 1);
        if (math) {
          e.preventDefault();
          hideImgHandle();
          removeMathNodeAt(math);
          return;
        }
        // Avoid browser "select whole table" when deleting an empty line next to a table.
        const block = currentBlock();
        const blockText = block ? (block.textContent || '').replace(/[\u200B\u00A0\s]/g, '') : '';
        const isEmptyBlock = block && !block.closest('table') && !blockText &&
          !block.querySelector('img, hr, [data-math], table, ul, ol, pre, blockquote');
        if (isEmptyBlock) {
          const next = block.nextElementSibling;
          const prev = block.previousElementSibling;
          if (e.key === 'Delete' && next && next.tagName === 'TABLE') {
            e.preventDefault();
            ensureHistoryBase();
            const target = next.querySelector('th, td');
            block.remove();
            if (target) placeCaretInCell(target); else placeCaretAtEnd(ed);
            setHtml(currentHtml());
            commitHistory();
            updateTableBar();
            return;
          }
          if (e.key === 'Backspace' && prev && prev.tagName === 'TABLE') {
            e.preventDefault();
            ensureHistoryBase();
            const cells = prev.querySelectorAll('td, th');
            const target = cells[cells.length - 1];
            block.remove();
            if (target) placeCaretInCell(target); else placeCaretAtEnd(ed);
            setHtml(currentHtml());
            commitHistory();
            updateTableBar();
            return;
          }
        }
        // Also catch non-empty? no. But catch empty block where currentBlock() is the editor-root-ish case is not needed.
        // Handle case: caret at end of block (empty or not) and next is table: browser may select table on Delete.
        if (e.key === 'Delete' && block && !block.closest('table')) {
          const next = block.nextElementSibling;
          if (next && next.tagName === 'TABLE') {
            // If caret is at end of this block, browser would select table. Remove empty block or move caret into table.
            const r = sel.getRangeAt(0);
            const atEnd = (() => { try { const tail=document.createRange(); tail.selectNodeContents(block); tail.setStart(r.endContainer,r.endOffset); return tail.toString().replace(/[\u200B\u00A0\s]/g,'')===''; } catch { return false; } })();
            if (atEnd && isEmptyBlock) {
              e.preventDefault();
              ensureHistoryBase();
              const target = next.querySelector('th, td');
              block.remove();
              if (target) placeCaretInCell(target);
              setHtml(currentHtml());
              commitHistory();
              updateTableBar();
              return;
            }
          }
        }
      }
    }
    if (!menuState && !mod && !e.altKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && sel.isCollapsed && selValid(sel.getRangeAt(0))) {
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const math = neighborMathFromCaret(sel.getRangeAt(0), dir);
        if (math) {
          const m = math.closest ? math.closest(MATH_SELECTOR) : math;
          if (m && m.getAttribute('data-math') === 'block') {
            e.preventDefault();
            hideImgHandle();
            caretAcrossBlockMath(m, dir);
            return;
          }
          if (m) {
            e.preventDefault();
            hideImgHandle();
            setCaretBeforeOrAfter(m, dir > 0);
            return;
          }
        }
      }
    }
    if (mod && e.code === 'Space') {
      e.preventDefault();
      clearFormatting();
      return;
    }
    if (mod && !e.altKey && e.shiftKey && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      saveSel();
      openLinkForSelection();
      return;
    }
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const cell = selectedTableCellFromSelection();
      if (cell) {
        e.preventDefault();
        if (menuState) closeMenu();
        moveTableCell(cell, e.shiftKey);
        return;
      }
      const block = currentBlock();
      const pre = block && (block.tagName === 'PRE' ? block : (block.closest ? block.closest('pre') : null));
      if (pre && ed.contains(pre)) {
        e.preventDefault();
        if (menuState) closeMenu();
        handleCodeTab(pre, e.shiftKey);
        return;
      }
      const li = listItemForSelection();
      if (li) {
        e.preventDefault();
        if (menuState) closeMenu();
        handleListIndent(li, e.shiftKey);
        return;
      }
    }
    if (!menuState && e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const cell = selectedTableCellFromSelection();
      if (cell) {
        e.preventDefault();
        ensureHistoryBase();
        hideImgHandle();
        const sel = window.getSelection();
        if (sel && sel.rangeCount && selValid(sel.getRangeAt(0))) {
          const r = sel.getRangeAt(0);
          r.deleteContents();
          const br = document.createElement('br');
          r.insertNode(br);
          const after = document.createRange();
          after.setStartAfter(br);
          after.collapse(true);
          sel.removeAllRanges();
          sel.addRange(after);
        }
        setHtml(currentHtml());
        commitHistory();
        saveSel();
        updateTableBar();
        return;
      }
    }
    if (!menuState && e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const li = listItemForSelection();
      if (li && isEmptyListItem(li)) {
        e.preventDefault();
        ensureHistoryBase();
        exitEmptyListItem(li);
        setHtml(currentHtml());
        commitHistory();
        updateBlockLabel();
        return;
      }
    }
    if (!menuState && e.key === 'Backspace' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const li = listItemForSelection();
      const sel = window.getSelection();
      if (li && sel && sel.rangeCount && sel.isCollapsed) {
        const off = captureSelectionOffsets(li);
        if (off && off.start === 0 && off.end === 0) {
          e.preventDefault();
          handleListIndent(li, true); // nested -> outdent, top-level -> paragraph
          return;
        }
      }
    }
    if (!menuState) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = menuState.items.length;
      if (!n) return;
      menuState.active = (menuState.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      renderMenu();
    } else if (e.key === 'Enter') {
      if (menuState.items[menuState.active]) {
        e.preventDefault();
        executeMenu(menuState.items[menuState.active]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu();
    }
  });

  ed.addEventListener('beforeinput', (e) => {
    if (e.inputType === 'historyUndo') { e.preventDefault(); undo(); }
    else if (e.inputType === 'historyRedo') { e.preventDefault(); redo(); }
  });
  ed.addEventListener('input', () => {
    if (maybeConvertMathTyping()) { updateSlash(); updateBlockLabel(); return; }
    scheduleHistory(); updateSlash(); updateBlockLabel();
    if (tableBarEl && !tableBarEl.hidden) positionTableBar();
    if (codeBarEl && !codeBarEl.hidden) positionCodeBar();
  });
  ed.addEventListener('keyup', (e) => {
    if (e.key !== 'Escape' && (!menuState || menuState.mode !== 'slash')) updateSlash();
    updateBlockLabel();
  });

  document.addEventListener('selectionchange', () => {
    if (!ed.isConnected) return;
    const s = window.getSelection();
    if (s && s.rangeCount && selValid(s.getRangeAt(0))) {
      savedRange = s.getRangeAt(0).cloneRange();
      updateBubble();
      updateBlockLabel();
      updateTableBar();
      updateCodeBar();
      if (pasteState) positionPasteBar();
      if (menuState && menuState.mode === 'slash' && !ed.contains(s.getRangeAt(0).startContainer)) closeMenu();
    } else {
      bubbleEl.hidden = true;
      hideTableBar();
      hideCodeBar();
      if (menuState && menuState.mode === 'slash') closeMenu();
    }
  });

  document.addEventListener('mousedown', (e) => {
    if (!ed.isConnected) return;
    if (menuState && !menuEl.contains(e.target) && !e.target.closest('.toolbar .tb-btn[data-menu]')) closeMenu();
    if (pasteState && !pasteBarEl.contains(e.target)) dismissPaste();
    if (codeLangMenuEl && !codeLangMenuEl.hidden && !codeBarEl.contains(e.target)) hideCodeLangMenu();
  });

  window.addEventListener('scroll', () => {
    if (!ed.isConnected) return;
    if (!bubbleEl.hidden) updateBubble();
    if (pasteState) positionPasteBar();
    if (tableBarEl && !tableBarEl.hidden) positionTableBar();
    if (codeBarEl && !codeBarEl.hidden) positionCodeBar();
  }, true);
  window.addEventListener('resize', () => {
    if (!ed.isConnected) return;
    if (!bubbleEl.hidden) updateBubble();
    if (pasteState) positionPasteBar();
    if (tableBarEl && !tableBarEl.hidden) positionTableBar();
    if (codeBarEl && !codeBarEl.hidden) positionCodeBar();
  });

  const applyClipboardImageWidth = () => {
    if (!clipboardImage) return;
    const imgs = [...ed.querySelectorAll('img')];
    const img = imgs[imgs.length - 1];
    if (!img) { clipboardImage = null; return; }
    const apply = () => {
      if (clipboardImage && img.naturalWidth === clipboardImage.naturalWidth &&
          img.naturalHeight === clipboardImage.naturalHeight && clipboardImage.width) {
        img.style.width = clipboardImage.width;
        const px = parseInt(clipboardImage.width, 10);
        if (Number.isFinite(px)) img.setAttribute('width', String(px));
        setHtml(currentHtml());
      }
      clipboardImage = null;
    };
    if (img.complete) apply(); else img.addEventListener('load', apply, { once: true });
  };

  // Copy/cut with math atoms stays canonical (`data-math`/`data-tex`, no KaTeX markup).
  function handleMathClipboard(e, cut) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !selValid(sel.getRangeAt(0))) return;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return;
    const frag = range.cloneContents();
    const holder = document.createElement('div');
    holder.appendChild(frag);
    if (!holder.querySelector(MATH_SELECTOR)) return;
    e.preventDefault();
    canonicalHtmlFragment(holder);
    const plain = plainTextWithMathFromFragment(holder);
    e.clipboardData.setData('text/html', holder.innerHTML);
    e.clipboardData.setData('text/plain', plain);
    if (!cut) return;
    ensureHistoryBase();
    range.deleteContents();
    for (const p of ed.querySelectorAll(':scope > p')) {
      if (!p.childNodes.length) p.innerHTML = '<br>';
    }
    if (!ed.firstChild) ed.innerHTML = EMPTY_HTML;
    const r = document.createRange();
    r.selectNodeContents(ed);
    r.collapse(true);
    // Prefer the collapsed position at the deletion point when still valid.
    if (range.startContainer && range.startContainer.isConnected && ed.contains(range.startContainer)) {
      try { r.setStart(range.startContainer, range.startOffset); r.collapse(true); } catch {}
    }
    const s = window.getSelection();
    if (s) { s.removeAllRanges(); s.addRange(r); }
    hideImgHandle();
    saveSel();
    setHtml(currentHtml());
    commitHistory();
    updateBlockLabel();
  }
  ed.addEventListener('copy', (e) => handleMathClipboard(e, false));
  ed.addEventListener('cut', (e) => handleMathClipboard(e, true));

  // Insert images (paste & drop)
  ed.addEventListener('paste', async (e) => {
    const items = [...(e.clipboardData?.items || [])].filter((i) => i.type.startsWith('image/'));
    if (!items.length) {
      const rawText = e.clipboardData?.getData('text/plain') || '';
      const text = rawText.trim();
      // Bare URL in the clipboard -> insert it automatically as a link
      if (text && /^https?:\/\/\S+$/i.test(text)) {
        e.preventDefault();
        saveSel();
        restoreSel();
        ensureHistoryBase();
        document.execCommand('insertHTML', false, `<a href="${text}" target="_blank">${text}</a>`);
        setHtml(currentHtml());
        commitHistory();
        return;
      }
      // External HTML: sanitize and show the paste bar with rich/structure/text variants.
      const html = e.clipboardData?.getData('text/html') || '';
      if (html.trim()) {
        const sanitizedForTable = sanitizePastedHtml(html);
        if (/<table[\s>]/i.test(sanitizedForTable)) {
          e.preventDefault();
          saveSel();
          restoreSel();
          insertHtmlAsBlock(sanitizedForTable);
          return;
        }
      }
      if (text && (!html.trim() || htmlToPlain(html).trim() === text)) {
        const tableHtml = markdownTableToHtml(rawText);
        if (tableHtml) {
          e.preventDefault();
          saveSel();
          restoreSel();
          insertHtmlAsBlock(tableHtml);
          return;
        }
      }
      if (html.trim() && /data-math\s*=/i.test(html)) {
        e.preventDefault();
        saveSel();
        restoreSel();
        startPaste(html);
        return;
      }
      if (text && textHasMathSyntax(rawText) && (!html.trim() || htmlToPlain(html).trim() === text)) {
        e.preventDefault();
        saveSel();
        restoreSel();
        ensureHistoryBase();
        insertPastedMathText(rawText);
        setHtml(currentHtml());
        commitHistory();
        updateBlockLabel();
        return;
      }
      if (html.trim()) {
        e.preventDefault();
        saveSel();
        restoreSel();
        startPaste(html);
      }
      return;
    }
    e.preventDefault();
    saveSel();
    for (const item of items) {
      const file = item.getAsFile();
      if (file) await insertImageFile(file, (html) => { ensureHistoryBase(); restoreSel(true); document.execCommand('insertHTML', false, html); setHtml(currentHtml()); applyClipboardImageWidth(); commitHistory(); }, getProjectId);
    }
  });

  // Clicking a link in the editor -> external browser
  ed.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && a.href) {
      e.preventDefault();
      e.stopPropagation();
      api.openExternal(a.href);
    }
  });

  // Native image drag is disabled; file drops still use the dashed target.
  ed.addEventListener('dragover', (e) => {
    e.preventDefault();
    const types = e.dataTransfer ? [...e.dataTransfer.types] : [];
    if (types.includes('Files')) ed.classList.add('drop-active');
  });
  ed.addEventListener('dragleave', () => ed.classList.remove('drop-active'));
  ed.addEventListener('dragstart', (e) => {
    if (e.target.closest && e.target.closest('img')) e.preventDefault();
  });
  ed.addEventListener('drop', async (e) => {
    e.preventDefault();
    ed.classList.remove('drop-active');
    saveSel();
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
    for (const f of files) {
      await insertImageFile(f, (html) => { ensureHistoryBase(); restoreSel(true); document.execCommand('insertHTML', false, html); setHtml(currentHtml()); commitHistory(); }, getProjectId);
    }
  });

  // Reusable handle for hosts that swap content in place (e.g. page tabs)
  // without rebuilding the editor and losing selection/image overlays.
  return {
    element: ed,
    getValue: () => currentHtml(),
    setValue(html) {
      hideImgHandle();
      closeMenu();
      closeLinkPop();
      closeAltPop();
      closeMathPop();
      dismissPaste();
      hideTableBar();
      hideCodeBar();
      bubbleEl.hidden = true;
      ed.innerHTML = html || EMPTY_HTML;
      hydrateMath(ed);
      applyWidthFallback();
      resetHistory();
    },
    focus() { ed.focus(); },
  };
}

async function insertImageFile(file, insert, getProjectId = null) {
  const dataUrl = await new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.readAsDataURL(file);
  });
  const [meta, b64] = dataUrl.split(',');
  const mime = meta.match(/data:(.*?);/)[1];
  const imgUrl = await api.saveImage(mime, b64, file.name, getProjectId ? getProjectId() : null);
  const src = (imgUrl.startsWith('/') || imgUrl.startsWith('http') || imgUrl.startsWith('appimg:'))
    ? imgUrl
    : ('appimg:///' + imgUrl);
  insert(`<img src="${src}"><br>`);
}

/* Screenshot button: starts the system capture tool (in Electron) and then inserts the
   new clipboard image at the cursor. In the browser via URL scheme
   (Windows: ms-screenclip:, Linux: mytodos-shot:, override via localStorage
   'mytodos-shot-scheme'); without a scheme: insert an existing image immediately,
   otherwise wait up to 15 s. */
async function readClipboardShot() {
  try {
    if (window.electronBridge?.readClipboardImage) return await window.electronBridge.readClipboardImage();
    return (await api.readClipboardImage?.()) || null;
  } catch { return null; }
}

async function uploadAndInsertShot(img, insert, projectId = null) {
  const url = await api.saveImage(img.mime, img.base64, img.filename || 'screenshot.png', projectId);
  const src = (url.startsWith('/') || url.startsWith('http') || url.startsWith('appimg:')) ? url : ('appimg:///' + url);
  insert?.(`<img src="${src}"><br>`);
}

/* Browser: start the capture tool via a registered URL scheme (the browser may ask first) */
function launchScreenshotViaScheme() {
  const url = /Windows/i.test(navigator.userAgent)
    ? 'ms-screenclip:'
    : (localStorage.getItem('mytodos-shot-scheme') || 'mytodos-shot:');
  if (!url) return false;
  try {
    const a = document.createElement('a');
    a.href = url;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  } catch { return false; }
}

/* Waits until an image matching accepted(sig) is in the clipboard, then inserts it */
function waitForShot(accepted, insert, timeoutMs, projectId = null) {
  return new Promise((resolve) => {
    const started = Date.now();
    const id = setInterval(async () => {
      const img = await readClipboardShot();
      if (img && accepted(img.sig || '')) {
        clearInterval(id); if (shotPoll === id) shotPoll = null;
        try { await uploadAndInsertShot(img, insert, projectId); } catch (err) { console.error('[screenshot]', err); }
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(id); if (shotPoll === id) shotPoll = null;
        resolve();
      }
    }, 500);
    shotPoll = id;
  });
}

export { buildEditor };
