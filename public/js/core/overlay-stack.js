'use strict';

/** In-memory navigation stack for internal links between overlay instances. */

import { api } from './api.js';
import { tr } from './format.js';

const factories = new Map();
const stack = [];
let creatingLinked = false;
let rendering = false;
let sequence = 0;

function baseEntries() {
  return [...factories.entries()].map(([kind, value]) => ({ kind, api: value.baseApi, base: true }));
}

function isOpen(entry) {
  return entry.base ? entry.api.isOpen() : (entry.opening || entry.api.isOpen());
}

function rootOf(entry) {
  return entry.api.getRoot?.() || null;
}

function currentEntries() {
  return [...baseEntries().filter(isOpen), ...stack.filter(isOpen)];
}

function captureScroll(root) {
  if (!root) return [];
  return [root, ...root.querySelectorAll('.overlay-card, .project-scroll, .overlay-content, .editor')]
    .map((element) => ({ element, top: element.scrollTop, left: element.scrollLeft }));
}

function restoreScroll(states) {
  for (const state of states || []) {
    if (!state.element.isConnected) continue;
    state.element.scrollTop = state.top;
    state.element.scrollLeft = state.left;
  }
}

function toast(message) {
  document.querySelector('.overlay-stack-toast')?.remove();
  const element = document.createElement('div');
  element.className = 'overlay-stack-toast';
  element.setAttribute('role', 'status');
  element.textContent = message;
  document.body.appendChild(element);
  setTimeout(() => element.remove(), 2800);
}

/** Registers the first (normal) factory instance and its base API. */
export function registerOverlayFactory(kind, factory, baseApi) {
  if (creatingLinked || factories.has(kind)) return;
  factories.set(kind, { factory, baseApi });
}

/** Returns whether at least one linked overlay is open. */
export function hasOverlayStack() {
  return stack.some(isOpen);
}

function setUnderlying(entry, underlying, zIndex = null) {
  const root = rootOf(entry);
  if (!root) return;
  root.inert = underlying;
  root.classList.toggle('overlay-stack-underlying', underlying);
  if (underlying) root.setAttribute('aria-hidden', 'true');
  else root.removeAttribute('aria-hidden');
  if (zIndex !== null) root.style.zIndex = String(zIndex);
}

function focusTop() {
  const entry = stack[stack.length - 1];
  const root = entry && rootOf(entry);
  if (!root) return;
  const target = root.querySelector('[data-testid="overlay-title"], [data-testid="project-title"], input, [contenteditable="true"], button');
  target?.focus?.({ preventScroll: true });
}

/** Renders all linked instances and synchronizes inert/focus stacking state. */
export function renderOverlayStack() {
  if (rendering) return;
  rendering = true;
  const removed = [];
  try {
    for (let index = stack.length - 1; index >= 0; index -= 1) {
      const entry = stack[index];
      if (entry.opening || entry.api.isOpen()) continue;
      rootOf(entry)?.remove();
      stack.splice(index, 1);
      removed.push(entry);
    }
    for (const entry of stack) {
      if (entry.kind === 'task') entry.api.renderOverlay();
      else entry.api.renderProjectOverlay();
    }

    const bases = baseEntries();
    const top = stack[stack.length - 1] || null;
    for (const entry of bases) setUnderlying(entry, !!top && isOpen(entry));
    stack.forEach((entry, index) => {
      const root = rootOf(entry);
      if (root && !root.dataset.overlayStackId) {
        entry.domId = `mytodos-${entry.kind}-overlay-${++sequence}`;
        root.dataset.overlayStackId = entry.domId;
        root.id = entry.domId;
      }
      if (root) root.style.padding = `${48 + index * 14}px`;
      setUnderlying(entry, entry !== top, 600 + index * 20);
    });

    if (removed.length) {
      const entry = removed[0];
      restoreScroll(entry.scrollState);
      const focus = entry.returnFocus;
      if (focus?.isConnected && !focus.closest('[inert]')) focus.focus({ preventScroll: true });
      else focusTop();
    }
  } finally {
    rendering = false;
  }
}

async function flushCurrent() {
  const results = await Promise.allSettled(currentEntries().map((entry) => entry.api.flush?.()));
  return results.every((result) => result.status === 'fulfilled');
}

/** Resolves and opens an internal target as a new overlay stack entry. */
export async function navigateInternal(target, sourceAnchor = null) {
  let resolved;
  try {
    resolved = (await api.resolveLinkTarget(target.type, target.id)).target;
  } catch {
    toast(tr('Linkziel nicht verfügbar.'));
    return false;
  }
  if (!resolved) {
    toast(tr('Linkziel nicht verfügbar.'));
    return false;
  }
  const returnFocus = sourceAnchor || document.activeElement;
  if (!(await flushCurrent())) {
    toast(tr('Speichern fehlgeschlagen. Bitte erneut versuchen.'));
    return false;
  }

  const origin = currentEntries().filter(isOpen).pop();
  const scrollState = captureScroll(origin ? rootOf(origin) : null);
  const kind = resolved.type === 'task' ? 'task' : 'project';
  const registration = factories.get(kind);
  if (!registration) {
    toast(tr('Linkziel nicht verfügbar.'));
    return false;
  }

  const overrides = { overlayLinked: true };
  if (kind === 'project') overrides.openTask = (id) => navigateInternal({ type: 'task', id });
  let instance;
  creatingLinked = true;
  try { instance = registration.factory(overrides); } finally { creatingLinked = false; }
  const entry = {
    kind,
    id: resolved.id,
    api: instance,
    opening: true,
    returnFocus,
    scrollState,
  };
  stack.push(entry);
  try {
    if (kind === 'task') instance.openTask(resolved.id);
    else {
      instance.open(resolved.projectId);
      if (resolved.type === 'project_page') instance.selectPage(resolved.id);
    }
    entry.opening = false;
    renderOverlayStack();
    focusTop();
    return true;
  } catch (error) {
    entry.opening = false;
    stack.splice(stack.indexOf(entry), 1);
    rootOf(entry)?.remove();
    renderOverlayStack();
    toast(error.message || tr('Linkziel nicht verfügbar.'));
    return false;
  }
}

/** Handles Escape for the top linked overlay; returns true when consumed. */
export function handleOverlayStackEscape(event) {
  if (handleOverlayModalEscape(event)) return true;
  if (!stack.length) return dismissProjectPicker(baseEntries().find((entry) => entry.kind === 'project')?.api?.getRoot(), event);
  const entry = stack[stack.length - 1];
  const root = rootOf(entry);
  if (entry.kind === 'project' && dismissProjectPicker(root, event)) return true;
  const linkPop = root?.querySelector('.link-pop');
  if (linkPop) {
    consumeEscape(event);
    linkPop.querySelector('.cancel')?.click();
    return true;
  }
  if (entry.kind === 'task' && entry.api.getOverlay()?.sub) {
    consumeEscape(event);
    entry.api.setOverlay({ ...entry.api.getOverlay(), sub: null });
    entry.api.renderOverlay();
    return true;
  }
  if (entry.kind === 'project' && entry.api.restoreMaximizedCard?.()) {
    consumeEscape(event);
    return true;
  }
  consumeEscape(event);
  if (entry.kind === 'task') entry.api.closeOverlay();
  else entry.api.close();
  renderOverlayStack();
  return true;
}

/** Closes the top modal dialog, if one is open. */
export function handleOverlayModalEscape(event) {
  const mermaid = document.getElementById('mermaid-modal');
  if (mermaid && !mermaid.hidden) {
    consumeEscape(event);
    mermaid.querySelector('[data-mm="close"]')?.click();
    return true;
  }
  const dialogs = [...document.querySelectorAll('.confirm-backdrop')];
  const dialog = dialogs.at(-1);
  const closeButton = dialog?.querySelector('.c-no, .acc-close, #rev-close');
  if (!closeButton) return false;
  consumeEscape(event);
  closeButton.click();
  return true;
}

function consumeEscape(event) {
  event.preventDefault();
  event.stopPropagation();
}

function dismissProjectPicker(root, event) {
  const panel = root?.querySelector('[data-el="existingPanel"]');
  if (!panel || panel.style.display === 'none') return false;
  consumeEscape(event);
  const toggle = root.querySelector('[data-el="existingToggle"]');
  toggle?.click();
  toggle?.focus({ preventScroll: true });
  return true;
}
