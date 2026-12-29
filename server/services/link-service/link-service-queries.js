'use strict';

/** ACL-aware read side for link targets, forward links and backlinks. */

function installLinkServiceQueries(__ctx) {
  async function objectExists(q, type, id) {
    const objectType = __ctx.assertObjectType(type);
    const table = { task: 'tasks', project: 'projects', project_page: 'project_pages' }[objectType];
    const result = await q.query(`SELECT 1 AS present FROM ${table} WHERE id = $1`, [String(id || '')]);
    return !!result.rows[0];
  }

  async function readableObject(q, userId, type, id, includeContent = true) {
    const objectType = __ctx.assertObjectType(type);
    const objectId = String(id || '');
    let row;
    let allowed = false;

    if (objectType === 'task') {
      const result = await q.query(
        `SELECT t.id, t.title, t.project_id, p.name AS project_name, t.note AS content,
                'html' AS content_format, NULL AS content_doc
         FROM tasks t LEFT JOIN projects p ON p.id = t.project_id WHERE t.id = $1`,
        [objectId]
      );
      row = result.rows[0];
      allowed = !!row && await __ctx.access.authorize(q, {
        userId, action: 'task.read', resource: { type: 'task', id: objectId },
      });
    } else if (objectType === 'project') {
      const result = await q.query(
        `SELECT id, name AS title, id AS project_id, name AS project_name,
                description AS content, 'html' AS content_format, NULL AS content_doc
         FROM projects WHERE id = $1`,
        [objectId]
      );
      row = result.rows[0];
      allowed = !!row && await __ctx.access.authorize(q, {
        userId, action: 'project.read', resource: { type: 'project', id: objectId },
      });
    } else {
      const result = await q.query(
        `SELECT pp.id, pp.title, pp.project_id, p.name AS project_name, pp.content,
                pp.content_format, pp.content_doc
         FROM project_pages pp JOIN projects p ON p.id = pp.project_id WHERE pp.id = $1`,
        [objectId]
      );
      row = result.rows[0];
      allowed = !!row && await __ctx.access.authorize(q, {
        userId, action: 'project.read', resource: { type: 'project', id: row.project_id },
      });
    }
    if (!row || !allowed) return null;
    if (objectType === 'task' && row.project_id &&
        !(await __ctx.access.authorize(q, {
          userId, action: 'project.read', resource: { type: 'project', id: row.project_id },
        }))) {
      row = { ...row, project_id: null, project_name: '' };
    }

    const input = {
      content: row.content || '',
      doc: row.content_doc,
      contentFormat: row.content_format === 'blocks' ? 'blocks' : 'html',
    };
    return {
      type: objectType,
      id: row.id,
      title: row.title || '',
      projectId: row.project_id || null,
      projectName: row.project_name || '',
      content: input.content,
      doc: input.doc,
      contentFormat: input.contentFormat,
      excerpt: includeContent ? __ctx.excerptFrom(input) : '',
    };
  }

  function publicObject(object, includeExcerpt = false) {
    if (!object) return null;
    const result = {
      type: object.type,
      id: object.id,
      title: object.title,
      projectId: object.projectId,
      projectName: object.projectName,
    };
    if (includeExcerpt) result.excerpt = object.excerpt || '';
    return result;
  }

  async function resolveLinkTarget(userId, type, id) {
    const object = await readableObject(__ctx.db, userId, type, id, false);
    return publicObject(object);
  }

  async function resolveLinkTargetFor(q, userId, type, id) {
    const object = await readableObject(q, userId, type, id, false);
    return publicObject(object);
  }

  async function listTargets(userId, { q = '', types = null, limit = 20 } = {}) {
    const query = String(q || '').trim().slice(0, 200);
    const selected = types && types.length ? types.map(__ctx.assertObjectType) : [...__ctx.OBJECT_TYPES];
    const max = Math.max(1, Math.min(50, Number(limit) || 20));
    const targets = [];

    if (selected.includes('task')) {
      const result = await __ctx.db.query(
        `SELECT t.id, t.title,
                CASE WHEN ${__ctx.access.projectMembershipPredicate('t', 'project_id')}
                  THEN t.project_id ELSE NULL END AS visible_project_id,
                CASE WHEN ${__ctx.access.projectMembershipPredicate('t', 'project_id')}
                  THEN p.name ELSE '' END AS project_name
         FROM tasks t
         LEFT JOIN projects p ON p.id = t.project_id
         WHERE ${__ctx.access.taskVisibilityPredicate('t')}
           AND ($2 = '' OR t.title ILIKE '%' || $2 || '%')
         ORDER BY t.title ASC, t.id ASC LIMIT 50`,
        [userId, query]
      );
      for (const row of result.rows) {
        targets.push({ type: 'task', id: row.id, title: row.title || '', projectId: row.visible_project_id || null, projectName: row.project_name || '' });
      }
    }
    if (selected.includes('project')) {
      const result = await __ctx.db.query(
        `SELECT p.id, p.name AS title, p.id AS project_id, p.name AS project_name
         FROM projects p
         WHERE ${__ctx.access.projectMembershipPredicate('p')}
           AND ($2 = '' OR p.name ILIKE '%' || $2 || '%')
         ORDER BY p.name ASC, p.id ASC LIMIT 50`,
        [userId, query]
      );
      for (const row of result.rows) {
        targets.push({ type: 'project', id: row.id, title: row.title || '', projectId: row.project_id || null, projectName: row.project_name || '' });
      }
    }
    if (selected.includes('project_page')) {
      const result = await __ctx.db.query(
        `SELECT pp.id, pp.title, pp.project_id, p.name AS project_name
         FROM project_pages pp
         JOIN projects p ON p.id = pp.project_id
         WHERE ${__ctx.access.projectMembershipPredicate('pp', 'project_id')}
           AND ($2 = '' OR pp.title ILIKE '%' || $2 || '%' OR p.name ILIKE '%' || $2 || '%')
         ORDER BY pp.title ASC, pp.id ASC LIMIT 50`,
        [userId, query]
      );
      for (const row of result.rows) {
        targets.push({ type: 'project_page', id: row.id, title: row.title || '', projectId: row.project_id || null, projectName: row.project_name || '' });
      }
    }

    targets.sort((a, b) => a.title.localeCompare(b.title) || a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
    return targets.slice(0, max);
  }

  async function listForward(userId, fromType, fromId) {
    const sourceType = __ctx.assertObjectType(fromType);
    const source = await readableObject(__ctx.db, userId, sourceType, fromId, false);
    if (!source) return null;
    const result = await __ctx.db.query(
      'SELECT id, to_type, to_id, relation FROM links WHERE from_type = $1 AND from_id = $2 ORDER BY created_at, id',
      [sourceType, String(fromId || '')]
    );
    const links = [];
    for (const row of result.rows) {
      const target = await readableObject(__ctx.db, userId, row.to_type, row.to_id, false);
      if (!target) continue;
      links.push({
        id: row.id,
        relation: row.relation,
        fromType: sourceType,
        fromId: source.id,
        toType: row.to_type,
        toId: row.to_id,
        target: publicObject(target),
      });
    }
    return links;
  }

  async function listBacklinks(userId, toType, toId) {
    const targetType = __ctx.assertObjectType(toType);
    const target = await readableObject(__ctx.db, userId, targetType, toId, false);
    if (!target) return null;
    const result = await __ctx.db.query(
      'SELECT id, from_type, from_id, relation FROM links WHERE to_type = $1 AND to_id = $2 ORDER BY created_at, id',
      [targetType, String(toId || '')]
    );
    const links = [];
    for (const row of result.rows) {
      const source = await readableObject(__ctx.db, userId, row.from_type, row.from_id, true);
      if (!source) continue;
      links.push({
        id: row.id,
        relation: row.relation,
        fromType: row.from_type,
        fromId: row.from_id,
        toType: targetType,
        toId: target.id,
        source: publicObject(source, true),
      });
    }
    return links;
  }

  return { objectExists, readableObject, publicObject, resolveLinkTarget, resolveLinkTargetFor, listTargets, listForward, listBacklinks };
}

module.exports = { installLinkServiceQueries };
