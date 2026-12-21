'use strict';

/**
 * KaTeX view layer: load/render/hydrate math nodes, canonicalize, and map
 * DOM boundaries to/from character offsets (math is atomic).
 */

import { tr } from '../../core/format.js';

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

export {
  MATH_SELECTOR, loadKatex, katexOptions, renderMathInto, hydrateMathNode,
  hydrateMath, canonicalizeMath, canonicalHtmlFragment, isMathEl, mathLength,
  subtreeTextLength, domOffsetAtPoint, domPointAtOffset,
};
