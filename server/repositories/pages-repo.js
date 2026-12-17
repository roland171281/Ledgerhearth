'use strict';

const { ERROR_CODES, HttpError } = require('../errors');
const { uid } = require('../domain');

/**
 * Generic owner-scoped page collection.
 *
 * First consumer: optional project description pages (`table: 'project_pages'`,
 * `ownerColumn: 'project_id'`). The factory is entity-agnostic so other owners
 * (task notes, day notes, ...) can reuse it by passing their own table,
 * access resolver and change hook.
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
    return {
      id: row.id,
      ownerId: row.owner_id || null,
      title: row.title || '',
      content: row.content || '',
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
    return `id, ${oc} AS owner_id, title, content, position, created_by, updated_by, created_at, updated_at`;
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

  async function listPages(userId, ownerId) {
    await requireRead(db, userId, ownerId);
    return listRows(db, ownerId);
  }

  async function createPage(userId, ownerId, input = {}, actor = 'system') {
    await requireWrite(db, userId, ownerId);
    const title = cleanTitle(input.title);
    const content = cleanContent(input.content);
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
          `INSERT INTO ${t} (id, ${oc}, title, content, position, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $6)`,
          [id, ownerId, title, content, position, userId]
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
    return db.transaction(async (tx) => {
      const cur = await findPage(tx, pageId);
      if (!cur) throw notFound();
      await requireWrite(tx, userId, cur.owner_id);
      const before = onChange ? await metaRows(tx, cur.owner_id) : null;
      const sets = ['updated_at = NOW()', 'updated_by = $1'];
      const vals = [userId];
      if (patch.title !== undefined) {
        vals.push(cleanTitle(patch.title));
        sets.push(`title = $${vals.length}`);
      }
      if (patch.content !== undefined) {
        vals.push(cleanContent(patch.content));
        sets.push(`content = $${vals.length}`);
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
    listPages, createPage, updatePage, deletePage, reorderPages, listPagesForOwnerIds,
  };
}

module.exports = { createPagesRepo };
