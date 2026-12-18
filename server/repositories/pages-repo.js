'use strict';

const { ERROR_CODES, HttpError } = require('../errors');
const { uid } = require('../domain');
const {
  normalizeDoc,
  htmlToDoc,
  docToHtml,
  markdownToDoc,
  emptyDoc,
} = require('../services/documents');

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
 * - `resolveAccess(q, userId, ownerId)` returns `{ read, write }` or null.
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

function createPagesRepo(db, {
  table,
  ownerColumn,
  resolveAccess,
  onChange = null,
  notFoundMessage = 'Nicht gefunden',
} = {}) {
  const t = assertIdent(table);
  const oc = assertIdent(ownerColumn);
  if (typeof resolveAccess !== 'function') throw new Error('createPagesRepo requires resolveAccess');

  function mapPage(row) {
    if (!row) return null;
    const contentFormat = row.content_format === 'blocks' ? 'blocks' : 'html';
    return {
      id: row.id,
      ownerId: row.owner_id || null,
      title: row.title || '',
      content: row.content || '',
      contentFormat,
      doc: contentFormat === 'blocks' ? parseStoredDoc(row.content_doc) : null,
      revision: Number(row.revision) || 1,
      position: Number(row.position) || 0,
      createdBy: row.created_by || null,
      updatedBy: row.updated_by || null,
      createdAt: row.created_at || null,
      updatedAt: row.updated_at || null,
    };
  }

  function cleanTitle(title) {
    return String(title === undefined || title === null ? '' : title).trim();
  }

  function cleanContent(content) {
    return String(content === undefined || content === null ? '' : content);
  }

  function notFound() {
    return new HttpError(404, ERROR_CODES.NOT_FOUND, notFoundMessage);
  }
  function forbidden() {
    return new HttpError(403, ERROR_CODES.PROJECT_FORBIDDEN, 'Keine Berechtigung für diese Seiten');
  }

  function columns() {
    return `id, ${oc} AS owner_id, title, content, content_format, content_doc, revision, position, created_by, updated_by, created_at, updated_at`;
  }

  async function findPage(q, pageId) {
    const r = await q.query(`SELECT ${columns()} FROM ${t} WHERE id = $1`, [pageId]);
    return r.rows[0] || null;
  }

  async function listRows(q, ownerId) {
    const r = await q.query(
      `SELECT ${columns()} FROM ${t} WHERE ${oc} = $1 ORDER BY position ASC, id ASC`,
      [ownerId]
    );
    return r.rows.map(mapPage);
  }

  async function metaRows(q, ownerId) {
    const r = await q.query(
      `SELECT id, title FROM ${t} WHERE ${oc} = $1 ORDER BY position ASC, id ASC`,
      [ownerId]
    );
    return r.rows.map((row) => ({ id: row.id, title: row.title || '' }));
  }

  async function requireRead(q, userId, ownerId) {
    const access = await resolveAccess(q, userId, ownerId);
    if (!access || !access.read) throw notFound();
    return access;
  }
  async function requireWrite(q, userId, ownerId) {
    const access = await resolveAccess(q, userId, ownerId);
    if (!access || !access.read) throw notFound();
    if (!access.write) throw forbidden();
    return access;
  }

  async function getPage(userId, pageId) {
    const row = await findPage(db, pageId);
    if (!row) throw notFound();
    await requireRead(db, userId, row.owner_id);
    return mapPage(row);
  }

  async function listPages(userId, ownerId) {
    await requireRead(db, userId, ownerId);
    return listRows(db, ownerId);
  }

  async function createPage(userId, ownerId, input = {}, actor = 'system') {
    await requireWrite(db, userId, ownerId);
    const title = cleanTitle(input.title);
    const formatInput = validateFormat(input.contentFormat ?? input.content_format);
    const docInput = parseDocInput(input);
    const hasContent = input.content !== undefined;

    let contentFormat = 'html';
    let doc = null;
    let content = '';

    if (docInput.provided) {
      if (formatInput === 'html') {
        throw validationError('doc/markdown kann nicht mit contentFormat html kombiniert werden');
      }
      if (hasContent) {
        throw validationError('Bitte entweder content (HTML) oder doc/markdown senden');
      }
      contentFormat = 'blocks';
      doc = docInput.doc;
      content = docToHtml(doc);
    } else if (formatInput === 'blocks') {
      if (hasContent) {
        throw validationError('content ist bei contentFormat blocks ungültig; bitte doc oder markdown senden');
      }
      contentFormat = 'blocks';
      doc = emptyDoc();
      content = docToHtml(doc);
    } else {
      content = cleanContent(input.content);
    }

    const id = uid('pg');
    try {
      return await db.transaction(async (tx) => {
        const before = onChange ? await metaRows(tx, ownerId) : null;
        const nextR = await tx.query(
          `SELECT COALESCE(MAX(position), -1) + 1 AS next FROM ${t} WHERE ${oc} = $1`,
          [ownerId]
        );
        const position = Number(nextR.rows[0]?.next) || 0;
        await tx.query(
          `INSERT INTO ${t} (id, ${oc}, title, content, content_format, content_doc, revision, position, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, 1, $7, $8, $8)`,
          [id, ownerId, title, content, contentFormat, doc ? JSON.stringify(doc) : null, position, userId]
        );
        const created = mapPage(await findPage(tx, id));
        if (onChange) {
          await onChange(tx, {
            userId, ownerId, actor, action: 'create',
            before, after: await metaRows(tx, ownerId),
          });
        }
        return created;
      });
    } catch (err) {
      // Owner vanished between access check and insert (FK) → behave like 404.
      if (err && (err.code === '23503' || /foreign key/i.test(String(err.message || '')))) throw notFound();
      throw err;
    }
  }

  async function updatePage(userId, pageId, patch = {}, actor = 'system') {
    const expectedRevision = pickExpectedRevision(patch);
    return db.transaction(async (tx) => {
      const curRow = await findPage(tx, pageId);
      if (!curRow) throw notFound();
      await requireWrite(tx, userId, curRow.owner_id);
      const cur = mapPage(curRow);

      if (expectedRevision !== null && expectedRevision !== cur.revision) {
        const err = new HttpError(
          409,
          ERROR_CODES.REVISION_CONFLICT,
          `Revision-Konflikt: aktuelle Revision ist ${cur.revision}, erwartet wurde ${expectedRevision}`
        );
        err.details = { currentRevision: cur.revision };
        throw err;
      }

      const before = onChange ? await metaRows(tx, cur.owner_id) : null;
      const formatInput = validateFormat(patch.contentFormat ?? patch.content_format);
      const docInput = parseDocInput(patch);
      const hasContent = patch.content !== undefined;

      let nextFormat = cur.contentFormat;
      let nextDoc = cur.doc;
      let nextContent = cur.content;

      if (cur.contentFormat === 'blocks') {
        if (hasContent) {
          throw validationError('content ist bei contentFormat blocks ungültig; bitte doc oder markdown senden');
        }
        if (formatInput === 'html') {
          throw validationError('contentFormat kann bei blocks nicht auf html zurückgesetzt werden');
        }
        if (docInput.provided) nextDoc = docInput.doc;
      } else if (docInput.provided) {
        if (hasContent) throw validationError('Bitte entweder content (HTML) oder doc/markdown senden');
        nextFormat = 'blocks';
        nextDoc = docInput.doc;
      } else if (formatInput === 'blocks') {
        if (hasContent) {
          throw validationError('content ist bei contentFormat blocks ungültig; bitte doc oder markdown senden');
        }
        console.warn(`[documents] legacy page ${pageId} converted to blocks (opt-in)`);
        nextFormat = 'blocks';
        nextDoc = htmlToDoc(cur.content);
      } else if (hasContent) {
        nextFormat = 'html';
        nextDoc = null;
        nextContent = cleanContent(patch.content);
      }

      if (nextFormat === 'blocks') {
        if (!nextDoc) {
          // Defensive: normalized blocks document should always exist.
          nextDoc = htmlToDoc(nextContent);
        }
        nextContent = docToHtml(nextDoc);
      } else {
        nextDoc = null;
      }

      const sets = [
        'updated_at = NOW()',
        'updated_by = $1',
        'revision = revision + 1',
        'content_format = $2',
        'content_doc = $3::jsonb',
        'content = $4',
      ];
      const vals = [userId, nextFormat, nextDoc ? JSON.stringify(nextDoc) : null, nextContent];
      if (patch.title !== undefined) {
        vals.push(cleanTitle(patch.title));
        sets.push(`title = $${vals.length}`);
      }
      if (patch.position !== undefined) {
        const pos = Number(patch.position);
        vals.push(Number.isFinite(pos) ? Math.trunc(pos) : 0);
        sets.push(`position = $${vals.length}`);
      }
      vals.push(pageId);
      await tx.query(`UPDATE ${t} SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
      const updated = mapPage(await findPage(tx, pageId));
      if (onChange) {
        await onChange(tx, {
          userId, ownerId: cur.owner_id, actor, action: 'update',
          before, after: await metaRows(tx, cur.owner_id),
        });
      }
      return updated;
    });
  }

  async function deletePage(userId, pageId, actor = 'system') {
    return db.transaction(async (tx) => {
      const cur = await findPage(tx, pageId);
      if (!cur) return false;
      await requireWrite(tx, userId, cur.owner_id);
      const before = onChange ? await metaRows(tx, cur.owner_id) : null;
      const r = await tx.query(`DELETE FROM ${t} WHERE id = $1`, [pageId]);
      if (r.rowCount === 0) return false;
      if (onChange) {
        await onChange(tx, {
          userId, ownerId: cur.owner_id, actor, action: 'delete',
          before, after: await metaRows(tx, cur.owner_id),
        });
      }
      return true;
    });
  }

  async function reorderPages(userId, ownerId, ids, actor = 'system') {
    if (!Array.isArray(ids)) {
      throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'ids muss eine Liste sein');
    }
    await requireWrite(db, userId, ownerId);
    return db.transaction(async (tx) => {
      const before = onChange ? await metaRows(tx, ownerId) : null;
      const rows = await listRows(tx, ownerId);
      const known = new Set(rows.map((p) => p.id));
      const ordered = [];
      const seen = new Set();
      for (const raw of ids) {
        const id = String(raw);
        if (known.has(id) && !seen.has(id)) { ordered.push(id); seen.add(id); }
      }
      for (const p of rows) if (!seen.has(p.id)) ordered.push(p.id);
      for (let i = 0; i < ordered.length; i++) {
        await tx.query(
          `UPDATE ${t} SET position = $1, updated_at = NOW(), updated_by = $2 WHERE id = $3 AND ${oc} = $4`,
          [i, userId, ordered[i], ownerId]
        );
      }
      if (onChange) {
        await onChange(tx, {
          userId, ownerId, actor, action: 'update',
          before, after: await metaRows(tx, ownerId),
        });
      }
      return listRows(tx, ownerId);
    });
  }

  /** Bulk list for state assembly: pages of several owners the user can read. */
  async function listPagesForOwnerIds(q, ownerIds) {
    const ids = (ownerIds || []).map(String);
    if (!ids.length) return [];
    const r = await q.query(
      `SELECT ${columns()} FROM ${t} WHERE ${oc} = ANY($1::text[]) ORDER BY ${oc} ASC, position ASC, id ASC`,
      [ids]
    );
    return r.rows.map(mapPage);
  }

  return {
    getPage, listPages, createPage, updatePage, deletePage, reorderPages, listPagesForOwnerIds,
  };
}

module.exports = { createPagesRepo };
