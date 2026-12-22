'use strict';

/** Shared client-side representation of canonical internal rich-text links. */

export const INTERNAL_LINK_DEFS = Object.freeze({
  task: Object.freeze({ kind: 'task', prefix: 'task', idKey: 'taskId', dataAttr: 'data-task-id', label: 'Aufgabe' }),
  project: Object.freeze({ kind: 'project', prefix: 'project', idKey: 'projectId', dataAttr: 'data-project-id', label: 'Projekt' }),
  project_page: Object.freeze({ kind: 'page', prefix: 'page', idKey: 'pageId', dataAttr: 'data-page-id', label: 'Projektseite' }),
});

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;

/** Returns the internal target represented by an anchor, or null. */
export function parseInternalLink(anchor) {
  if (!anchor || !anchor.getAttribute) return null;
  const href = anchor.getAttribute('href') || '';
  for (const [type, def] of Object.entries(INTERNAL_LINK_DEFS)) {
    const prefix = `#${def.prefix}-`;
    if (!href.startsWith(prefix)) continue;
    let id = '';
    try { id = decodeURIComponent(href.slice(prefix.length).split(/[?#]/)[0]); } catch { return null; }
    if (!ID_RE.test(id)) return null;
    return { type, id, kind: def.kind, title: (anchor.textContent || '').trim() };
  }
  return null;
}

/** Builds a canonical fragment for an API target. */
export function internalLinkHref(target) {
  const def = INTERNAL_LINK_DEFS[target?.type];
  if (!def || !ID_RE.test(String(target?.id || ''))) return '';
  return `#${def.prefix}-${encodeURIComponent(target.id)}`;
}

/** Applies canonical href/data attributes and removes stale link metadata. */
export function setInternalLinkAttributes(anchor, target) {
  const href = internalLinkHref(target);
  if (!anchor || !href) return false;
  const def = INTERNAL_LINK_DEFS[target.type];
  for (const item of Object.values(INTERNAL_LINK_DEFS)) anchor.removeAttribute(item.dataAttr);
  anchor.setAttribute('href', href);
  anchor.setAttribute(def.dataAttr, target.id);
  anchor.removeAttribute('target');
  anchor.removeAttribute('rel');
  return true;
}

/** Finds the closest anchor for a DOM range. */
export function anchorForRange(range, editor) {
  if (!range || !editor) return null;
  let node = range.startContainer;
  if (node.nodeType === 3) node = node.parentElement;
  const anchor = node?.closest?.('a') || null;
  return anchor && editor.contains(anchor) ? anchor : null;
}
