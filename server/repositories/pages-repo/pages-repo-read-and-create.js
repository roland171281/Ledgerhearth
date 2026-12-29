'use strict';

/**
 * Page row projection, access/query helpers, and read/create operations.
 */

function installPageReadsAndCreate(__ctx) {
  
  
    function mapPage(row) {
      if (!row) return null;
      const contentFormat = row.content_format === 'blocks' ? 'blocks' : 'html';
      return {
        id: row.id,
        ownerId: row.owner_id || null,
        title: row.title || '',
        content: row.content || '',
        contentFormat,
        doc: contentFormat === 'blocks' ? __ctx.parseStoredDoc(row.content_doc) : null,
        revision: Number(row.revision) || 1,
        position: Number(row.position) || 0,
        createdBy: row.created_by || null,
        updatedBy: row.updated_by || null,
        createdAt: row.created_at || null,
        updatedAt: row.updated_at || null,
      };
    }

    async function projectPage(q, userId, row) {
      const page = __ctx.mapPage(row);
      if (!__ctx.projectNote || typeof __ctx.links?.resolveLinkTargetFor !== 'function' || !userId) return page;
      const originalContent = page.content;
      const projected = await __ctx.projectNote(q, userId, `project_page:${page.id}:content`, page.content);
      page.content = projected.note;
      if (projected.preservationToken) page.preservationToken = projected.preservationToken;
      if (page.contentFormat === 'blocks') {
        page.doc = __ctx.htmlToDoc(page.content);
        if (projected.preservationToken && typeof __ctx.preservation?.issue === 'function') {
          page.preservationToken = __ctx.preservation.issue(
            userId,
            `project_page:${page.id}:content`,
            originalContent,
            __ctx.docToHtml(page.doc)
          );
        }
      }
      return page;
    }
  
  
  
    function cleanTitle(title) {
      return String(title === undefined || title === null ? '' : title).trim();
    }
  
  
  
    function cleanContent(content) {
      return String(content === undefined || content === null ? '' : content);
    }
  
  
  
    function notFound() {
      return new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, __ctx.notFoundMessage);
    }
  
  
    function forbidden() {
      return new __ctx.HttpError(403, __ctx.ERROR_CODES.PROJECT_FORBIDDEN, 'Keine Berechtigung für diese Seiten');
    }
  
  
  
    function columns() {
      return `id, ${__ctx.oc} AS owner_id, title, content, content_format, content_doc, revision, position, created_by, updated_by, created_at, updated_at`;
    }
  
  
  
    async function findPage(q, pageId) {
      const r = await q.query(`SELECT ${__ctx.columns()} FROM ${__ctx.t} WHERE id = $1`, [pageId]);
      return r.rows[0] || null;
    }
  
  
  
    async function findPageRows(q, ownerId) {
      const r = await q.query(
        `SELECT ${__ctx.columns()} FROM ${__ctx.t} WHERE ${__ctx.oc} = $1 ORDER BY position ASC, id ASC`,
        [ownerId]
      );
      return r.rows;
    }

    async function listRows(q, ownerId, userId = null) {
      const rows = await __ctx.findPageRows(q, ownerId);
      if (!userId) return rows.map(__ctx.mapPage);
      return Promise.all(rows.map((row) => __ctx.projectPage(q, userId, row)));
    }
  
  
  
    async function metaRows(q, ownerId) {
      const r = await q.query(
        `SELECT id, title FROM ${__ctx.t} WHERE ${__ctx.oc} = $1 ORDER BY position ASC, id ASC`,
        [ownerId]
      );
      return r.rows.map((row) => ({ id: row.id, title: row.title || '' }));
    }
  
  
  
    async function requireRead(q, userId, ownerId) {
      const allowed = await __ctx.access.authorize(q, {
        userId, action: 'project.pages.read', resource: { type: 'project', id: ownerId },
      });
      if (!allowed) throw __ctx.notFound();
      return true;
    }
  
  
    async function requireWrite(q, userId, ownerId) {
      await __ctx.requireRead(q, userId, ownerId);
      const allowed = await __ctx.access.authorize(q, {
        userId, action: 'project.pages.write', resource: { type: 'project', id: ownerId },
      });
      if (!allowed) throw __ctx.forbidden();
      return true;
    }


    async function lockAndRequireWrite(tx, userId, ownerId) {
      await __ctx.access.lockProjectTx(tx, ownerId);
      return __ctx.requireWrite(tx, userId, ownerId);
    }
  
  
  
    async function getPage(userId, pageId) {
      const row = await __ctx.findPage(__ctx.db, pageId);
      if (!row) throw __ctx.notFound();
      await __ctx.requireRead(__ctx.db, userId, row.owner_id);
      return __ctx.projectPage(__ctx.db, userId, row);
    }
  
  
  
    async function listPages(userId, ownerId) {
      await __ctx.requireRead(__ctx.db, userId, ownerId);
      return __ctx.listRows(__ctx.db, ownerId, userId);
    }
  
  
  
    async function createPage(userId, ownerId, input = {}, actor = 'system') {
      const id = __ctx.uid('pg');
      try {
        return await __ctx.db.transaction(async (tx) => {
          await __ctx.lockAndRequireWrite(tx, userId, ownerId);
          const title = __ctx.cleanTitle(input.title);
          const formatInput = __ctx.validateFormat(input.contentFormat ?? input.content_format);
          const docInput = __ctx.parseDocInput(input);
          const hasContent = input.content !== undefined;
          let contentFormat = 'html';
          let doc = null;
          let content = '';
          if (docInput.provided) {
            if (formatInput === 'html') {
              throw __ctx.validationError('doc/markdown kann nicht mit contentFormat html kombiniert werden');
            }
            if (hasContent) {
              throw __ctx.validationError('Bitte entweder content (HTML) oder doc/markdown senden');
            }
            contentFormat = 'blocks';
            doc = docInput.doc;
            content = __ctx.docToHtml(doc);
          } else if (formatInput === 'blocks') {
            if (hasContent) {
              throw __ctx.validationError('content ist bei contentFormat blocks ungültig; bitte doc oder markdown senden');
            }
            contentFormat = 'blocks';
            doc = __ctx.emptyDoc();
            content = __ctx.docToHtml(doc);
          } else content = __ctx.cleanContent(input.content);
          const before = __ctx.onChange ? await __ctx.metaRows(tx, ownerId) : null;
          const nextR = await tx.query(
            `SELECT COALESCE(MAX(position), -1) + 1 AS next FROM ${__ctx.t} WHERE ${__ctx.oc} = $1`,
            [ownerId]
          );
          const position = Number(nextR.rows[0]?.next) || 0;
          await tx.query(
            `INSERT INTO ${__ctx.t} (id, ${__ctx.oc}, title, content, content_format, content_doc, revision, position, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, 1, $7, $8, $8)`,
            [id, ownerId, title, content, contentFormat, doc ? JSON.stringify(doc) : null, position, userId]
          );
          await __ctx.links?.syncSource(tx, {
            sourceType: 'project_page', sourceId: id, userId, content, doc, contentFormat,
          });
          const created = await __ctx.projectPage(tx, userId, await __ctx.findPage(tx, id));
          if (__ctx.onChange) {
            await __ctx.onChange(tx, {
              userId, ownerId, actor, action: 'create',
              before, after: await __ctx.metaRows(tx, ownerId),
            });
          }
          return created;
        });
      } catch (err) {
        // Owner vanished between access check and insert (FK) → behave like 404.
        if (err && (err.code === '23503' || /foreign key/i.test(String(err.message || '')))) throw __ctx.notFound();
        throw err;
      }
    }

    /**
     * Bulk list pages with membership checked in the same SQL snapshot.
     * @param {object} q Query-capable database handle.
     * @param {string} userId Current actor.
     * @param {string[]} ownerIds Candidate project IDs from state assembly.
     * @returns {Promise<object[]>} Current-member pages for those projects.
     */
    async function listPagesForOwnerIds(q, userId, ownerIds) {
      const ids = (ownerIds || []).map(String);
      if (!userId || !ids.length) return [];
      const r = await q.query(
        `SELECT ${__ctx.columns()} FROM ${__ctx.t} pp
         WHERE ${__ctx.oc} = ANY($2::text[])
           AND ${__ctx.access.projectMembershipPredicate('pp', __ctx.oc)}
         ORDER BY ${__ctx.oc} ASC, position ASC, id ASC`,
        [userId, ids]
      );
      return Promise.all(r.rows.map((row) => __ctx.projectPage(q, userId, row)));
    }

  return {
    mapPage, projectPage, cleanTitle, cleanContent, notFound, forbidden, columns, findPage, findPageRows, listRows,
    metaRows, requireRead, requireWrite, lockAndRequireWrite, getPage, listPages, createPage, listPagesForOwnerIds,
  };
}

module.exports = { installPageReadsAndCreate };
