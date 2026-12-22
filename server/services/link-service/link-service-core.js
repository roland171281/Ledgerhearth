'use strict';

/** Write side of the derived link index: extraction, sync, cleanup, backfill. */

function installLinkServiceCore(__ctx) {
  function assertObjectType(type) {
    const value = String(type || '');
    if (!__ctx.OBJECT_TYPES.has(value)) {
      throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Unbekannter Link-Objekttyp');
    }
    return value;
  }

  function parseDoc(value) {
    if (!value) return null;
    if (typeof value === 'object') return value;
    try { return JSON.parse(value); } catch { return null; }
  }

  function docFromContent({ content = '', doc = null, contentFormat = 'html' } = {}) {
    const parsed = parseDoc(doc);
    if (parsed && contentFormat === 'blocks') return parsed;
    return __ctx.documents.htmlToDoc(String(content || ''));
  }

  function targetsFrom(input) {
    return __ctx.extractInternalLinks(docFromContent(input));
  }

  function targetKey(target) {
    return `${target.type}\0${target.id}`;
  }

  function excerptFrom(input) {
    const text = __ctx.documents.extractText(docFromContent(input)).replace(/\s+/g, ' ').trim();
    return text.length > 240 ? `${text.slice(0, 237)}…` : text;
  }

  async function syncSource(tx, {
    sourceType,
    sourceId,
    userId = null,
    content = '',
    doc = null,
    contentFormat = 'html',
    previousContent,
    previousDoc = null,
    previousContentFormat = 'html',
    validateNew = true,
  } = {}) {
    const fromType = assertObjectType(sourceType);
    const fromId = String(sourceId || '');
    if (!fromId) throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Link-Quelle fehlt');
    const next = targetsFrom({ content, doc, contentFormat });
    const hasPrevious = previousContent !== undefined || previousDoc !== undefined;
    const previous = hasPrevious
      ? targetsFrom({ content: previousContent || '', doc: previousDoc, contentFormat: previousContentFormat })
      : [];
    const previousKeys = new Set(previous.map(targetKey));
    const existingNext = [];

    for (const target of next) {
      const isNew = !previousKeys.has(targetKey(target));
      if (validateNew && userId && isNew) {
        const readable = await __ctx.readableObject(tx, userId, target.type, target.id, false);
        if (!readable) {
          throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Linkziel nicht gefunden');
        }
      }
      if (await __ctx.objectExists(tx, target.type, target.id)) existingNext.push(target);
    }

    const currentRows = await tx.query(
      'SELECT id, to_type, to_id FROM links WHERE from_type = $1 AND from_id = $2',
      [fromType, fromId]
    );
    const current = new Map(currentRows.rows.map((row) => [`${row.to_type}\0${row.to_id}`, row.id]));
    const desired = new Set(existingNext.map(targetKey));
    for (const [key, id] of current) {
      if (!desired.has(key)) await tx.query('DELETE FROM links WHERE id = $1', [id]);
    }
    for (const target of existingNext) {
      if (current.has(targetKey(target))) continue;
      await tx.query(
        `INSERT INTO links (id, from_type, from_id, to_type, to_id, relation)
         VALUES ($1, $2, $3, $4, $5, 'references')
         ON CONFLICT DO NOTHING`,
        [__ctx.uid('l'), fromType, fromId, target.type, target.id]
      );
    }
    return existingNext.length;
  }

  async function cleanupObject(tx, type, id) {
    const objectType = assertObjectType(type);
    const objectId = String(id || '');
    if (!objectId) return 0;
    const result = await tx.query(
      `DELETE FROM links
       WHERE (from_type = $1 AND from_id = $2) OR (to_type = $1 AND to_id = $2)`,
      [objectType, objectId]
    );
    return Number(result.rowCount) || 0;
  }

  async function cleanupProject(tx, projectId) {
    const id = String(projectId || '');
    const pages = await tx.query('SELECT id FROM project_pages WHERE project_id = $1', [id]);
    let count = await cleanupObject(tx, 'project', id);
    for (const row of pages.rows) count += await cleanupObject(tx, 'project_page', row.id);
    return count;
  }

  async function repairObjectLinks(tx, type, id) {
    const objectType = assertObjectType(type);
    const objectId = String(id || '');
    const groups = [
      ['task', await tx.query('SELECT id, note AS content FROM tasks ORDER BY id')],
      ['project', await tx.query('SELECT id, description AS content FROM projects ORDER BY id')],
      ['project_page', await tx.query('SELECT id, content, content_doc AS doc, content_format FROM project_pages ORDER BY id')],
    ];
    let repaired = 0;
    for (const [sourceType, result] of groups) {
      for (const row of result.rows) {
        const input = {
          content: row.content || '',
          doc: row.doc || null,
          contentFormat: row.content_format === 'blocks' ? 'blocks' : 'html',
        };
        const self = sourceType === objectType && row.id === objectId;
        const references = targetsFrom(input).some((target) => target.type === objectType && target.id === objectId);
        if (!self && !references) continue;
        await syncSource(tx, {
          sourceType,
          sourceId: row.id,
          ...input,
          validateNew: false,
        });
        repaired += 1;
      }
    }
    return repaired;
  }

  async function backfillLinks() {
    const stats = { tasks: 0, projects: 0, pages: 0, links: 0 };
    const tasks = await __ctx.db.query('SELECT id, note FROM tasks ORDER BY id');
    const projects = await __ctx.db.query('SELECT id, description FROM projects ORDER BY id');
    const pages = await __ctx.db.query(
      'SELECT id, content, content_doc, content_format FROM project_pages ORDER BY id'
    );

    async function run(sourceType, row, input) {
      const count = await __ctx.db.transaction((tx) => syncSource(tx, {
        sourceType,
        sourceId: row.id,
        ...input,
        validateNew: false,
      }));
      stats.links += count;
    }

    for (const row of tasks.rows) {
      await run('task', row, { content: row.note || '' });
      stats.tasks += 1;
    }
    for (const row of projects.rows) {
      await run('project', row, { content: row.description || '' });
      stats.projects += 1;
    }
    for (const row of pages.rows) {
      await run('project_page', row, {
        content: row.content || '',
        doc: row.content_doc,
        contentFormat: row.content_format === 'blocks' ? 'blocks' : 'html',
      });
      stats.pages += 1;
    }
    return stats;
  }

  return {
    assertObjectType,
    docFromContent,
    targetsFrom,
    excerptFrom,
    syncSource,
    cleanupObject,
    cleanupProject,
    repairObjectLinks,
    backfillLinks,
  };
}

module.exports = { installLinkServiceCore };
