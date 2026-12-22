'use strict';

/** Shared parsing, normalization and extraction for structured internal links. */

const { cleanString } = require('./schema/util');

const OBJECT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;
const INTERNAL_LINK_DEFS = {
  page: { idKey: 'pageId', prefix: 'page', dataAttr: 'data-page-id', objectType: 'project_page' },
  task: { idKey: 'taskId', prefix: 'task', dataAttr: 'data-task-id', objectType: 'task' },
  project: { idKey: 'projectId', prefix: 'project', dataAttr: 'data-project-id', objectType: 'project' },
};

function internalLinkDef(kind) {
  return INTERNAL_LINK_DEFS[String(kind || '').toLowerCase()] || null;
}

function cleanObjectId(value) {
  const id = cleanString(value, 120).trim();
  return OBJECT_ID_RE.test(id) ? id : '';
}

/** Returns undefined for non-internal marks, null for invalid internal marks. */
function normalizeInternalLink(mark) {
  const target = mark && typeof mark.target === 'object' && mark.target ? mark.target : {};
  const kind = String(mark?.kind || target.kind || '').toLowerCase();
  const def = internalLinkDef(kind);
  if (!def) return undefined;
  const id = cleanObjectId(mark?.[def.idKey] ?? target[def.idKey] ?? mark?.id ?? target.id);
  if (!id) return null;
  return { type: 'link', kind, [def.idKey]: id };
}

function decodeId(value) {
  try { return decodeURIComponent(String(value || '')); } catch { return ''; }
}

/** Parses canonical fragments and the legacy page-link spellings. */
function internalLinkFromHref(href) {
  const raw = String(href || '').trim();
  for (const [kind, def] of Object.entries(INTERNAL_LINK_DEFS)) {
    const fragment = `#${def.prefix}-`;
    if (raw.startsWith(fragment)) {
      const id = cleanObjectId(decodeId(raw.slice(fragment.length).split(/[?#]/)[0]));
      return id ? { type: 'link', kind, [def.idKey]: id } : null;
    }
  }
  // Legacy Markdown aliases for page links.
  let legacy = null;
  if (raw.startsWith('mytodos://page/')) legacy = raw.slice('mytodos://page/'.length);
  else if (raw.startsWith('page:')) legacy = raw.slice('page:'.length);
  if (legacy !== null) {
    const id = cleanObjectId(decodeId(legacy.split(/[?#]/)[0]).trim());
    return id ? { type: 'link', kind: 'page', pageId: id } : null;
  }
  return undefined;
}

function internalLinkHref(mark) {
  const normalized = normalizeInternalLink(mark);
  if (!normalized) return '';
  const def = internalLinkDef(normalized.kind);
  return `#${def.prefix}-${encodeURIComponent(normalized[def.idKey])}`;
}

/** Extracts unique internal targets from any normalized Block-AST. */
function extractInternalLinks(doc) {
  const found = new Map();
  function walk(value) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (value.type === 'link') {
      const mark = normalizeInternalLink(value);
      if (mark) {
        const def = internalLinkDef(mark.kind);
        const id = mark[def.idKey];
        found.set(`${def.objectType}\0${id}`, { type: def.objectType, id, kind: mark.kind });
      }
    }
    for (const child of Object.values(value)) walk(child);
  }
  walk(doc);
  return [...found.values()];
}

module.exports = {
  OBJECT_ID_RE,
  INTERNAL_LINK_DEFS,
  internalLinkDef,
  cleanObjectId,
  normalizeInternalLink,
  internalLinkFromHref,
  internalLinkHref,
  extractInternalLinks,
};
