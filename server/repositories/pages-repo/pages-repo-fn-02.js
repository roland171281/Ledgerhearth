'use strict';

/**
 * Factory module createPagesRepo: functions (pages-repo-fn-02).
 */

function installPagesRepoFn02(__ctx) {
  
  
    async function updatePage(userId, pageId, patch = {}, actor = 'system') {
      const expectedRevision = __ctx.pickExpectedRevision(patch);
      return __ctx.db.transaction(async (tx) => {
        const curRow = await __ctx.findPage(tx, pageId);
        if (!curRow) throw __ctx.notFound();
        await __ctx.requireWrite(tx, userId, curRow.owner_id);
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
        const cur = await __ctx.findPage(tx, pageId);
        if (!cur) return false;
        await __ctx.requireWrite(tx, userId, cur.owner_id);
        const before = __ctx.onChange ? await __ctx.metaRows(tx, cur.owner_id) : null;
        const r = await tx.query(`DELETE FROM ${__ctx.t} WHERE id = $1`, [pageId]);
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
      await __ctx.requireWrite(__ctx.db, userId, ownerId);
      return __ctx.db.transaction(async (tx) => {
        const before = __ctx.onChange ? await __ctx.metaRows(tx, ownerId) : null;
        const rows = await __ctx.listRows(tx, ownerId);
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
  
  
  
    /** Bulk list for state assembly: pages of several owners the user can read. */
    async function listPagesForOwnerIds(q, ownerIds) {
      const ids = (ownerIds || []).map(String);
      if (!ids.length) return [];
      const r = await q.query(
        `SELECT ${__ctx.columns()} FROM ${__ctx.t} WHERE ${__ctx.oc} = ANY($1::text[]) ORDER BY ${__ctx.oc} ASC, position ASC, id ASC`,
        [ids]
      );
      return r.rows.map(__ctx.mapPage);
    }

  return { updatePage, deletePage, reorderPages, listPagesForOwnerIds };
}

module.exports = { installPagesRepoFn02 };
