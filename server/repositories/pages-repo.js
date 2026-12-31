'use strict';

const { installPageReadsAndCreate } = require('./pages-repo/pages-repo-read-and-create.js');
const { installPageMutations } = require('./pages-repo/pages-repo-mutations.js');
const { configurePagesRepoContext } = require('./pages-repo/pages-repo-setup.js');

const { ERROR_CODES, HttpError } = require('../errors');
const { uid } = require('../domain');
const {
  normalizeDoc,
  htmlToDoc,
  docToHtml,
  markdownToDoc,
  emptyDoc,
} = require('../services/documents');
const { createHistoryDocumentProjector } = require('./history-document-projection');

/**
 * Generic owner-scoped page collection.
 *
 * `project_pages` stores documents in one of two formats:
 * - `'html'` (legacy): `content` is the source of truth, `content_doc` is NULL.
 * - `'blocks'`: `content_doc` (Block-AST v1 JSONB) is canonical; `content` is
 *   only the derived HTML cache and is never written directly in this mode.
 * Every write goes through this repository, which validates/normalizes blocks
 * and increments `revision`. Callers may send `expectedRevision`; a mismatch is
 * rejected with 409 `REVISION_CONFLICT` (including the current revision).
 *
 * - `table` / `ownerColumn` are trusted identifiers supplied at construction.
 * - `access` supplies project-page actions, membership predicates, and project locking.
 * - `onChange(q, { userId, ownerId, actor, before, after })` optionally records
 *   the page metadata change (id + title) in a transaction.
 */
const IDENT_RE = /^[a-z_][a-z0-9_]*$/i;

function assertIdent(name) {
  if (!IDENT_RE.test(String(name || ''))) throw new Error(`Invalid pages identifier: ${name}`);
  return name;
}

function validationError(message) {
  return new HttpError(400, ERROR_CODES.VALIDATION_ERROR, message);
}

function parseStoredDoc(value) {
  if (value === null || value === undefined) return null;
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { return null; }
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.blocks)) return null;
  try {
    return normalizeDoc(parsed);
  } catch {
    return null;
  }
}

function validateFormat(value) {
  if (value === undefined || value === null || value === '') return null;
  const format = String(value).toLowerCase();
  if (format !== 'html' && format !== 'blocks') {
    throw validationError('contentFormat muss html oder blocks sein');
  }
  return format;
}

function pickExpectedRevision(input) {
  const raw = input.expectedRevision !== undefined
    ? input.expectedRevision
    : input.expected_revision;
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    throw validationError('expectedRevision muss eine positive Ganzzahl sein');
  }
  return n;
}

function parseDocInput(input) {
  if (input.doc !== undefined) {
    if (input.doc === null) throw validationError('doc darf nicht null sein');
    return { provided: true, doc: normalizeDoc(input.doc) };
  }
  if (input.markdown !== undefined) {
    return {
      provided: true,
      doc: markdownToDoc(input.markdown === null ? '' : String(input.markdown)),
    };
  }
  return { provided: false, doc: null };
}

/**
 * Creates a page repository with centralized read and write authorization.
 * @param {object} db Query-capable database handle.
 * @param {{table: string, ownerColumn: string, access: {authorize: Function, lockProjectTx: Function, projectMembershipPredicate: Function}}} options Repository configuration.
 * @returns {object} Authorized page repository methods.
 * @throws {TypeError} When shared project authorization or locking is incomplete.
 */
function createPagesRepo(db, {
  table,
  ownerColumn,
  access,
  onChange = null,
  links = null,
  preservation = null,
  notFoundMessage = 'Nicht gefunden',
} = {}) {
  const __ctx = {
    db,
    table,
    ownerColumn,
    access,
    onChange,
    links,
    preservation,
    projectNote: createHistoryDocumentProjector(links, preservation).projectNote,
    notFoundMessage,
    assertIdent,
    parseStoredDoc,
    HttpError,
    ERROR_CODES,
    validateFormat,
    parseDocInput,
    validationError,
    docToHtml,
    emptyDoc,
    uid,
    pickExpectedRevision,
    htmlToDoc,
  };
  for (const install of [installPageReadsAndCreate, installPageMutations]) {
    Object.assign(__ctx, install(__ctx));
  }
  configurePagesRepoContext(__ctx);


  return {
    getPage: __ctx.getPage, listPages: __ctx.listPages, createPage: __ctx.createPage, updatePage: __ctx.updatePage, deletePage: __ctx.deletePage, reorderPages: __ctx.reorderPages, listPagesForOwnerIds: __ctx.listPagesForOwnerIds,
  };
}

module.exports = { createPagesRepo };
