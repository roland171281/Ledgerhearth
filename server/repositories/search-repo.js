'use strict';

/** Full-text search repository with live authorization filtering. */
const SEARCH_TYPES = ['task', 'comment', 'day_note', 'project', 'project_page', 'project_comment'];
function visibleToUser(access) {
  const taskVisibility = access.taskVisibilityPredicate('t');
  const projectVisibility = access.projectMembershipPredicate('d', 'project_id');
  return `(
  (d.source_type = 'task' AND EXISTS (
    SELECT 1 FROM tasks t WHERE t.id = d.source_id AND ${taskVisibility}
  ))
  OR (d.source_type = 'comment' AND EXISTS (
    SELECT 1 FROM comments c JOIN tasks t ON t.id = c.task_id
    WHERE c.id = d.source_id AND ${taskVisibility}
  ))
  OR (d.source_type = 'day_note' AND d.user_id = $1)
  OR (d.source_type IN ('project', 'project_page', 'project_comment') AND ${projectVisibility})
)`;
}

function makeSnippet(body, query, maxLength = 180) {
  const text = String(body || '').replace(/\s+/g, ' ').trim();
  if (text.length <= maxLength) return text;
  const words = String(query || '').trim().split(/\s+/).filter(Boolean);
  const lower = text.toLocaleLowerCase();
  const positions = words.map((word) => lower.indexOf(word.toLocaleLowerCase())).filter((index) => index >= 0);
  const start = Math.max(0, Math.min(...(positions.length ? positions : [0])) - Math.floor(maxLength / 3));
  const end = Math.min(text.length, start + maxLength);
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '');
}

/** Builds a parameter-safe AND query that also matches a final word prefix. */
function toPrefixTsquery(query) {
  return (String(query || '').match(/[\p{L}\p{N}_]+/gu) || [])
    .map((word) => `${word}:*`)
    .join(' & ');
}

/**
 * Creates the ACL-filtered full-text search repository.
 * @param {object} db Query-capable database handle.
 * @param {{access: {taskVisibilityPredicate: Function, projectMembershipPredicate: Function}}} dependencies Shared visibility policy.
 * @returns {{searchDocuments: Function}} Search repository methods.
 * @throws {TypeError} When the shared visibility policy is missing.
 */
function createSearchRepo(db, { access } = {}) {
  if (typeof access?.taskVisibilityPredicate !== 'function' ||
      typeof access?.projectMembershipPredicate !== 'function') {
    throw new TypeError('Search repository requires shared visibility policies.');
  }
  const visibleToUserSql = visibleToUser(access);
  const visibleProjectIdSql = `CASE WHEN ${access.projectMembershipPredicate('d', 'project_id')}
    THEN d.project_id ELSE NULL END`;
  async function searchDocuments(userId, { q, types = null, projectId = null, limit = 20, offset = 0 } = {}) {
    const queryText = String(q || '').trim();
    const tsquery = toPrefixTsquery(queryText);
    const maxResults = Math.max(1, Math.min(50, Number(limit) || 20));
    const start = Math.max(0, Math.min(100000, Number(offset) || 0));
    const result = await db.query(
      `WITH query AS (SELECT to_tsquery('simple', $2) AS terms)
       SELECT d.source_type, d.source_id, ${visibleProjectIdSql} AS visible_project_id,
              d.title, d.body, d.changed_at,
              (to_tsvector('simple', COALESCE(d.title, '')) @@ query.terms) AS title_matched,
              (to_tsvector('simple', COALESCE(d.body, '')) @@ query.terms) AS body_matched,
              CASE WHEN ${visibleProjectIdSql} IS NULL THEN '' ELSE p.name END AS project_name,
              c.task_id, dy.work_date,
              ts_rank(d.search_vector, query.terms) AS score
       FROM search_documents d CROSS JOIN query
       LEFT JOIN projects p ON p.id = d.project_id
       LEFT JOIN comments c ON d.source_type = 'comment' AND c.id = d.source_id
       LEFT JOIN days dy ON d.source_type = 'day_note'
         AND d.source_id = dy.user_id || ':' || dy.work_date
       WHERE numnode(query.terms) > 0
         AND d.search_vector @@ query.terms
         AND ${visibleToUserSql}
         AND ($3::text[] IS NULL OR d.source_type = ANY($3::text[]))
         AND ($4::text IS NULL OR ${visibleProjectIdSql} = $4)
       ORDER BY score DESC, d.changed_at DESC, d.source_type ASC, d.source_id ASC
       LIMIT $5 OFFSET $6`,
      [userId, tsquery, types && types.length ? types : null, projectId, maxResults, start]
    );
    const countResult = await db.query(
      `WITH query AS (SELECT to_tsquery('simple', $2) AS terms)
       SELECT d.source_type, COUNT(*) AS count
       FROM search_documents d CROSS JOIN query
       WHERE numnode(query.terms) > 0
         AND d.search_vector @@ query.terms
         AND ${visibleToUserSql}
         AND ($3::text IS NULL OR ${visibleProjectIdSql} = $3)
       GROUP BY d.source_type`,
      [userId, tsquery, projectId]
    );
    const counts = Object.fromEntries(SEARCH_TYPES.map((type) => [type, 0]));
    for (const row of countResult.rows) counts[row.source_type] = Number(row.count) || 0;
    const results = result.rows.map((row) => ({
      id: row.source_id,
      type: row.source_type,
      title: row.title || '',
      snippet: makeSnippet(row.title_matched && !row.body_matched ? row.title : row.body, queryText),
      titleMatched: !!row.title_matched,
      bodyMatched: !!row.body_matched,
      projectId: row.visible_project_id || null,
      projectName: row.project_name || '',
      taskId: row.task_id || null,
      workDate: row.work_date || null,
      updatedAt: row.changed_at,
      score: Number(row.score) || 0,
    }));
    return { results, counts };
  }

  return { searchDocuments };
}

module.exports = { createSearchRepo, SEARCH_TYPES, makeSnippet, toPrefixTsquery };
