'use strict';

/**
 * Factory module createPagesRepo: functions (pages-repo-fn-02).
 */

function installPagesRepoFn02(__ctx) {
  
  
    async function updatePage(userId, pageId, patch = {}, actor = 'system') {
      const expectedRevision = __ctx.pickExpectedRevision(patch);
      return __ctx.db.transaction(async (tx) => {
        const observed = await __ctx.findPage(tx, pageId);
        if (!observed) throw __ctx.notFound();
        await __ctx.lockAndRequireWrite(tx, userId, observed.owner_id);
        const curRow = await __ctx.findPage(tx, pageId);
        if (!curRow || curRow.owner_id !== observed.owner_id) throw __ctx.notFound();
        const cur = __ctx.mapPage(curRow);
  
        if (expectedRevision !== null && expectedRevision !== cur.revision) {
          const err = new __ctx.HttpError(
            409,
            __ctx.ERROR_CODES.REVISION_CONFLICT,
            `Revision-Konflikt: aktuelle Revision ist ${cur.revision}, erwartet wurde ${expectedRevision}`
          );
          err.details = { currentRevision: cur.revision };
          throw err;
        }
  
        const before = __ctx.onChange ? await __ctx.metaRows(tx, cur.owner_id) : null;
        const formatInput = __ctx.validateFormat(patch.contentFormat ?? patch.content_format);
        const docInput = __ctx.parseDocInput(patch);
        const hasContent = patch.content !== undefined;
  
        let nextFormat = cur.contentFormat;
        let nextDoc = cur.doc;
        let nextContent = cur.content;
  
        if (cur.contentFormat === 'blocks') {
          if (hasContent) {
            throw __ctx.validationError('content ist bei contentFormat blocks ungültig; bitte doc oder markdown senden');
          }
          if (formatInput === 'html') {
            throw __ctx.validationError('contentFormat kann bei blocks nicht auf html zurückgesetzt werden');
          }
          if (docInput.provided) nextDoc = docInput.doc;
        } else if (docInput.provided) {
          if (hasContent) throw __ctx.validationError('Bitte entweder content (HTML) oder doc/markdown senden');
          nextFormat = 'blocks';
          nextDoc = docInput.doc;
        } else if (formatInput === 'blocks') {
          if (hasContent) {
            throw __ctx.validationError('content ist bei contentFormat blocks ungültig; bitte doc oder markdown senden');
          }
          console.warn(`[documents] legacy page ${pageId} converted to blocks (opt-in)`);
          nextFormat = 'blocks';
          nextDoc = __ctx.htmlToDoc(cur.content);
        } else if (hasContent) {
          nextFormat = 'html';
          nextDoc = null;
          nextContent = __ctx.cleanContent(patch.content);
        }

        if (docInput.provided || hasContent) {
          const submitted = nextFormat === 'blocks' ? __ctx.docToHtml(nextDoc) : nextContent;
          const restored = __ctx.preservation?.restore(
            userId, `project_page:${pageId}:content`, submitted, patch.preservationToken
          );
          if (typeof restored === 'string' && restored !== submitted) {
            if (nextFormat === 'blocks') nextDoc = __ctx.htmlToDoc(restored);
            else nextContent = restored;
          }
        }
  
        if (nextFormat === 'blocks') {
          if (!nextDoc) {
            // Defensive: normalized blocks document should always exist.
            nextDoc = __ctx.htmlToDoc(nextContent);
          }
          nextContent = __ctx.docToHtml(nextDoc);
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
          vals.push(__ctx.cleanTitle(patch.title));
          sets.push(`title = $${vals.length}`);
        }
        if (patch.position !== undefined) {
          const pos = Number(patch.position);
          vals.push(Number.isFinite(pos) ? Math.trunc(pos) : 0);
          sets.push(`position = $${vals.length}`);
        }
        vals.push(pageId);
        await tx.query(`UPDATE ${__ctx.t} SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
        await __ctx.links?.syncSource(tx, {
          sourceType: 'project_page', sourceId: pageId, userId,
          content: nextContent, doc: nextDoc, contentFormat: nextFormat,
          previousContent: cur.content, previousDoc: cur.doc, previousContentFormat: cur.contentFormat,
        });
        const updated = __ctx.mapPage(await __ctx.findPage(tx, pageId));
        if (__ctx.onChange) {
          await __ctx.onChange(tx, {
            userId, ownerId: cur.owner_id, actor, action: 'update',
            before, after: await __ctx.metaRows(tx, cur.owner_id),
          });
        }
        return updated;
      });
    }
  
  
  
    async function deletePage(userId, pageId, actor = 'system') {
      return __ctx.db.transaction(async (tx) => {
        const observed = await __ctx.findPage(tx, pageId);
        if (!observed) return false;
        await __ctx.lockAndRequireWrite(tx, userId, observed.owner_id);
        const cur = await __ctx.findPage(tx, pageId);
        if (!cur || cur.owner_id !== observed.owner_id) return false;
        const before = __ctx.onChange ? await __ctx.metaRows(tx, cur.owner_id) : null;
        const r = await tx.query(`DELETE FROM ${__ctx.t} WHERE id = $1 AND ${__ctx.oc} = $2`, [pageId, cur.owner_id]);
        if (r.rowCount === 0) return false;
        await __ctx.links?.cleanupObject(tx, 'project_page', pageId);
        if (__ctx.onChange) {
          await __ctx.onChange(tx, {
            userId, ownerId: cur.owner_id, actor, action: 'delete',
            before, after: await __ctx.metaRows(tx, cur.owner_id),
          });
        }
        return true;
      });
    }
  
  
  
    async function reorderPages(userId, ownerId, ids, actor = 'system') {
      if (!Array.isArray(ids)) {
        throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'ids muss eine Liste sein');
      }
      return __ctx.db.transaction(async (tx) => {
        await __ctx.lockAndRequireWrite(tx, userId, ownerId);
        const before = __ctx.onChange ? await __ctx.metaRows(tx, ownerId) : null;
        const rows = await __ctx.listRows(tx, ownerId);
        const known = new Set(rows.map((p) => p.id));
        const seen = new Set();
        const ordered = ids.map((raw) => {
          const id = String(raw);
          if (!known.has(id) || seen.has(id)) {
            throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR,
              'Seitenreihenfolge enthält doppelte oder fremde IDs');
          }
          seen.add(id);
          return id;
        });
        for (const page of rows) if (!seen.has(page.id)) ordered.push(page.id);
        for (let i = 0; i < ordered.length; i++) {
          await tx.query(
            `UPDATE ${__ctx.t} SET position = $1, updated_at = NOW(), updated_by = $2 WHERE id = $3 AND ${__ctx.oc} = $4`,
            [i, userId, ordered[i], ownerId]
          );
        }
        if (__ctx.onChange) {
          await __ctx.onChange(tx, {
            userId, ownerId, actor, action: 'update',
            before, after: await __ctx.metaRows(tx, ownerId),
          });
        }
        return __ctx.listRows(tx, ownerId);
      });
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

  return { updatePage, deletePage, reorderPages, listPagesForOwnerIds };
}

module.exports = { installPagesRepoFn02 };
