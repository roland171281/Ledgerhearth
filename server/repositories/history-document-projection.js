'use strict';

/** Projects stored history HTML without changing unrelated legacy markup. */
const { internalLinkFromHref } = require('../services/documents/internal-links');
const { decodeEntities } = require('../services/documents/html/util');

function tagEnd(source, start) {
  let quote = '';
  for (let i = start + 2; i < source.length; i++) {
    const char = source[i];
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '>') return i + 1;
  }
  return source.length;
}

function anchorTagSpans(source) {
  const spans = [];
  const startTags = /<a\b/gi;
  let match;
  while ((match = startTags.exec(source))) {
    const end = tagEnd(source, match.index);
    if (source[end - 1] !== '>') break;
    spans.push([match.index, end]);
    startTags.lastIndex = end;
  }
  return spans;
}

function removeTypedTargetAttributes(tag) {
  return tag.replace(/\s+(?:href|data-page-id|data-task-id|data-project-id)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

function decodeAttributeValue(value) {
  const numeric = String(value).replace(/&#(?:x([\da-f]+)|([0-9]+));?/gi, (entity, hex, decimal) => {
    const codePoint = Number.parseInt(hex || decimal, hex ? 16 : 10);
    return codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : '\uFFFD';
  });
  return decodeEntities(numeric.replace(/&num;?/gi, '#'));
}

function tagAttributes(tag) {
  const attributes = [];
  const matcher = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const match of tag.slice(2, -1).matchAll(matcher)) {
    const rawValue = match[2] ?? match[3] ?? match[4] ?? '';
    attributes.push({ name: match[1].toLowerCase(), rawValue, value: decodeAttributeValue(rawValue) });
  }
  return attributes;
}

function hasUnknownEntity(value) {
  const known = new Set(['amp', 'lt', 'gt', 'quot', 'apos', 'nbsp', 'num']);
  return [...String(value).matchAll(/&(?:#(?:x[\da-f]+|\d+);?|[a-z][a-z0-9]+;)/gi)]
    .some(([entity]) => {
      const name = entity.slice(1).replace(/;$/, '').toLowerCase();
      return !name.startsWith('#') && !known.has(name);
    });
}

function internalTargetsForTag(tag) {
  const attributes = tagAttributes(tag);
  const hrefs = attributes.filter((item) => item.name === 'href');
  const typed = attributes.filter((item) => ['data-page-id', 'data-task-id', 'data-project-id'].includes(item.name));
  if (hrefs.length > 1 || typed.some((item) => !item.value)) return { invalid: true, targets: [] };
  const targets = [];
  if (hrefs.length) {
    // Unknown HTML entities may decode to URL syntax in browsers. Keep the
    // visible label but fail closed instead of leaving an ambiguous href.
    if (hrefs.some((href) => hasUnknownEntity(href.rawValue))) {
      return { invalid: true, targets: [] };
    }
    // WHATWG URL parsing removes tabs/newlines anywhere and trims leading and
    // trailing C0 controls/spaces before resolving a URL.
    const browserHref = hrefs[0].value.replace(/[\u0009-\u000d]/g, '')
      .replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
    const mark = internalLinkFromHref(browserHref);
    if (mark === null) return { invalid: true, targets: [] };
    if (mark) targets.push(mark);
  }
  for (const item of typed) {
    const kind = { 'data-page-id': 'page', 'data-task-id': 'task', 'data-project-id': 'project' }[item.name];
    const idKey = { page: 'pageId', task: 'taskId', project: 'projectId' }[kind];
    targets.push({ type: 'link', kind, [idKey]: item.value });
  }
  if (targets.length > 1) {
    const first = targets[0];
    if (targets.some((item) => item.kind !== first.kind ||
        (item.pageId || item.taskId || item.projectId) !== (first.pageId || first.taskId || first.projectId))) {
      return { invalid: true, targets: [] };
    }
  }
  return { invalid: false, targets };
}

/**
 * Creates actor-scoped redaction for note snapshots and subtask snapshots.
 * @param {{resolveLinkTargetFor: Function}} links Link resolver bound to the current SQL query.
 * @returns {{redactSnapshotDocuments: Function}} Snapshot projection operation.
 */
function createHistoryDocumentProjector(links, preservation = null) {
  async function projectNote(q, userId, resource, note) {
    const source = String(note || '');
    const spans = anchorTagSpans(source);
    if (!spans.length) return { note: source, preservationToken: null };
    let output = '';
    let cursor = 0;
    for (const [start, end] of spans) {
      const tag = source.slice(start, end);
      let projected = tag;
      const { invalid, targets } = internalTargetsForTag(tag);
      let readable = !invalid;
      for (const target of targets) {
        const type = { page: 'project_page', task: 'task', project: 'project' }[target.kind];
        const id = target.pageId || target.taskId || target.projectId;
        if (!(await links.resolveLinkTargetFor(q, userId, type, id))) readable = false;
      }
      if (targets.length || invalid) {
        if (!readable) projected = removeTypedTargetAttributes(tag);
      }
      output += source.slice(cursor, start) + projected;
      cursor = end;
    }
    const projected = output + source.slice(cursor);
    return {
      note: projected,
      preservationToken: resource ? preservation?.issue(userId, resource, source, projected) : null,
    };
  }

  async function redactNote(q, userId, note) {
    return (await projectNote(q, userId, null, note)).note;
  }

  async function redactSubtasks(q, userId, subtasks) {
    for (const subtask of subtasks || []) subtask.note = await redactNote(q, userId, subtask.note);
  }

  async function redactSnapshotDocuments(q, userId, changes, snapshot) {
    snapshot.note = await redactNote(q, userId, snapshot.note);
    await redactSubtasks(q, userId, snapshot.subtasks);
    if (changes.note) {
      changes.note.old = await redactNote(q, userId, changes.note.old);
      changes.note.new = await redactNote(q, userId, changes.note.new);
    }
    for (const side of ['old', 'new']) await redactSubtasks(q, userId, changes.subtasks?.[side]);
  }

  return { redactSnapshotDocuments, projectNote };
}

module.exports = { createHistoryDocumentProjector };
