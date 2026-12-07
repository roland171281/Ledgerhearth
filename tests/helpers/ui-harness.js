'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Headless UI-Harness fuer app.js.
 *
 * Idee: app.js ist bewusst als Browser-Skript gebaut (kein Modul). Statt es umzuschreiben,
 * laden wir index.html + app.js in einer simulierten Browser-Umgebung und testen die echte
 * UI-Logik (Rendering, Events, State-Updates) end-to-end im DOM.
 *
 * Das ist "state of the art" fuer dieses Projekt ohne neue Abhaengigkeiten:
 * - keine fremden Pakete (Playwright/Puppeteer nicht vorhanden)
 * - aber trotzdem echte DOM-Interaktion statt nur Funktions-Unit-Tests
 * - Netzwerk wird gemockt (fetch) => deterministisch, schnell, keine echten Server noetig
 */

function buildClassList(el) {
  const set = new Set();
  return {
    add(...xs) { xs.forEach((x) => x && set.add(x)); sync(); },
    remove(...xs) { xs.forEach((x) => set.delete(x)); sync(); },
    toggle(x, force) {
      const on = force === undefined ? !set.has(x) : !!force;
      if (on) set.add(x); else set.delete(x);
      sync();
      return on;
    },
    contains(x) { return set.has(x); },
    toString() { return [...set].join(' '); },
  };
  function sync() { el._className = [...set].join(' '); }
}

function parseClasses(str) { return String(str || '').split(/\s+/).filter(Boolean); }

class MiniNode {
  constructor() {
    this.parentNode = null;
    this.childNodes = [];
    this.ownerDocument = null;
    this.isConnected = false;
  }
  appendChild(node) {
    if (!node) return node;
    if (node.nodeType === 11 /* fragment */) {
      const kids = [...node.childNodes];
      kids.forEach((k) => this.appendChild(k));
      return node;
    }
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    node.ownerDocument = this.ownerDocument;
    this.childNodes.push(node);
    markConnected(node, this.isConnected);
    return node;
  }
  insertBefore(node, ref) {
    if (!ref) return this.appendChild(node);
    const idx = this.childNodes.indexOf(ref);
    if (idx === -1) return this.appendChild(node);
    if (node.nodeType === 11) {
      const kids = [...node.childNodes];
      kids.forEach((k, i) => this.insertBefore(k, this.childNodes[idx + i] || ref));
      return node;
    }
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    node.ownerDocument = this.ownerDocument;
    this.childNodes.splice(idx, 0, node);
    markConnected(node, this.isConnected);
    return node;
  }
  removeChild(node) {
    const idx = this.childNodes.indexOf(node);
    if (idx === -1) return node;
    this.childNodes.splice(idx, 1);
    node.parentNode = null;
    markConnected(node, false);
    return node;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  replaceChildren(...nodes) {
    [...this.childNodes].forEach((n) => { n.parentNode = null; markConnected(n, false); });
    this.childNodes = [];
    nodes.forEach((n) => this.appendChild(typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n));
  }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) {
    [...this.childNodes].forEach((n) => { n.parentNode = null; markConnected(n, false); });
    this.childNodes = [];
    if (v !== '' && v != null) this.appendChild(this.ownerDocument.createTextNode(String(v)));
  }
  contains(node) {
    if (node === this) return true;
    return this.childNodes.some((c) => c.contains && c.contains(node));
  }
}

function markConnected(node, connected) {
  node.isConnected = connected;
  if (node.childNodes) node.childNodes.forEach((c) => markConnected(c, connected));
}

class MiniText extends MiniNode {
  constructor(text) { super(); this.nodeType = 3; this._text = String(text); }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); }
}

class MiniComment extends MiniNode {
  constructor(text) { super(); this.nodeType = 8; this._text = String(text); }
  get textContent() { return this._text; }
}

class MiniFragment extends MiniNode {
  constructor() { super(); this.nodeType = 11; }
}

class MiniStyle {
  constructor() { this._map = {}; }
  setProperty(k, v) { this._map[k] = v; }
  getPropertyValue(k) { return this._map[k] || ''; }
}

class MiniElement extends MiniNode {
  constructor(tagName) {
    super();
    this.nodeType = 1;
    this.tagName = String(tagName).toUpperCase();
    this._className = '';
    this.classList = buildClassList(this);
    this.style = new MiniStyle();
    this.dataset = {};
    this.attributes = {};
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.checked = false;
    this.type = '';
    this.placeholder = '';
    this.title = '';
    this._innerHTML = '';
    this._listeners = new Map();
    this._id = '';
  }
  get id() { return this._id; }
  set id(v) { this._id = String(v); this.attributes.id = this._id; syncId(this); }
  get className() { return this._className; }
  set className(v) {
    this._className = String(v || '');
    // rebuild classList
    const cl = buildClassList(this);
    parseClasses(this._className).forEach((c) => cl.add(c));
    // preserve API object but reflect content; easiest: replace methods
    this.classList = cl;
    this.attributes.class = this._className;
  }
  setAttribute(name, value) {
    const v = String(value);
    this.attributes[name] = v;
    if (name === 'id') { this._id = v; syncId(this); }
    if (name === 'class') this.className = v;
    if (name === 'for') this.htmlFor = v;
    if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
    if (name === 'placeholder') this.placeholder = v;
    if (name === 'title') this.title = v;
    if (name === 'type') this.type = v;
    if (name === 'value') this.value = v;
  }
  getAttribute(name) {
    if (name === 'id') return this._id || null;
    if (name === 'class') return this._className || null;
    if (name in this.attributes) return this.attributes[name];
    return null;
  }
  hasAttribute(name) { return this.getAttribute(name) != null; }
  removeAttribute(name) { delete this.attributes[name]; if (name === 'id') { this._id = ''; } if (name === 'class') this.className = ''; }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const arr = this._listeners.get(type) || [];
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }
  dispatchEvent(ev) {
    ev.target = ev.target || this;
    ev.currentTarget = this;
    const list = [...(this._listeners.get(ev.type) || [])];
    for (const fn of list) fn.call(this, ev);
    // einfache Bubbling-Logik
    if (ev.bubbles && this.parentNode && !ev._stopped) {
      this.parentNode.dispatchEvent(ev);
    }
    return !ev.defaultPrevented;
  }
  click() { this.dispatchEvent(new MiniEvent('click', { bubbles: true })); }
  focus() { if (this.ownerDocument) this.ownerDocument.activeElement = this; }
  blur() { if (this.ownerDocument && this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(html) {
    this._innerHTML = String(html || '');
    // Kinder verwerfen
    [...this.childNodes].forEach((n) => { n.parentNode = null; markConnected(n, false); });
    this.childNodes = [];
    if (!this._innerHTML) return;
    parseHtmlInto(this.ownerDocument, this, this._innerHTML);
  }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get nextElementSibling() {
    if (!this.parentNode) return null;
    const sibs = this.parentNode.children;
    const i = sibs.indexOf(this);
    return sibs[i + 1] || null;
  }
  closest(selector) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (matchesSelector(cur, selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelector(sel) { return querySelectorAll(this, sel)[0] || null; }
  querySelectorAll(sel) { return querySelectorAll(this, sel); }
  getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  scrollIntoView() {}
}

function syncId(el) {
  if (!el.ownerDocument || !el._id) return;
  el.ownerDocument._ids.set(el._id, el);
}

class MiniEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = !!init.bubbles;
    this.target = null;
    this.currentTarget = null;
    this.defaultPrevented = false;
    this._stopped = false;
    this.key = init.key;
    this.ctrlKey = !!init.ctrlKey;
    this.metaKey = !!init.metaKey;
    this.shiftKey = !!init.shiftKey;
    this.clientX = init.clientX || 0;
    this.clientY = init.clientY || 0;
    this.button = init.button || 0;
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this._stopped = true; }
}

class MiniDocument extends MiniNode {
  constructor() {
    super();
    this.nodeType = 9;
    this.ownerDocument = this;
    this._ids = new Map();
    this.documentElement = new MiniElement('html');
    this.documentElement.ownerDocument = this;
    this.body = new MiniElement('body');
    this.body.ownerDocument = this;
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }
  createElement(tag) { const el = new MiniElement(tag); el.ownerDocument = this; return el; }
  createTextNode(text) { const n = new MiniText(text); n.ownerDocument = this; return n; }
  createDocumentFragment() { const f = new MiniFragment(); f.ownerDocument = this; return f; }
  getElementById(id) {
    // Map kann veraltete Knoten enthalten; DOM-Wahrheit prüfen.
    const el = this._ids.get(String(id));
    if (el && el.isConnected) return el;
    return this.querySelector(`#${cssEscape(id)}`);
  }
  querySelector(sel) { return this.documentElement.querySelector(sel); }
  querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); }
  addEventListener() {}
  removeEventListener() {}
}

function cssEscape(s) { return String(s).replace(/[^a-zA-Z0-9_-]/g, (m) => `\\${m}`); }
