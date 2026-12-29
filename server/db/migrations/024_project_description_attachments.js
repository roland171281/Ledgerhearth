/** Classifies and rotates legacy images referenced by one shared project. */
'use strict';

const rotateLegacyProjectAttachmentUrls = require('./022_attachment_url_rotation');

/**
 * Classify legacy images whose references are confined to one current project,
 * then rotate their URLs before those images become readable by project members.
 * @param {{ query: Function }} tx Transaction-scoped database client.
 * @returns {Promise<void>} Resolves after classification and URL rotation.
 */
module.exports = async function migrateProjectDescriptionAttachments(tx) {
  const legacy = await tx.query(
    "SELECT id FROM attachments WHERE scope_type = 'legacy' AND project_id IS NULL AND task_id IS NULL"
  );
  const projects = await tx.query('SELECT id, description FROM projects');
  const pages = await tx.query('SELECT project_id, content, content_doc::text AS content_doc FROM project_pages');
  const projectComments = await tx.query('SELECT project_id, text FROM project_comments');
  const projectHistory = await tx.query('SELECT project_id, changes::text AS changes FROM project_history');
  const privateContent = await loadPrivateContent(tx);
  const projectContent = [
    ...projects.rows.map((row) => row.description),
    ...pages.rows.flatMap((row) => [row.content, row.content_doc]),
    ...projectComments.rows.map((row) => row.text),
    ...projectHistory.rows.map((row) => row.changes),
  ];

  for (const { id } of legacy.rows) {
    const descriptionProjectIds = projects.rows
      .filter((project) => hasAttachmentReference(project.description, id))
      .map((project) => project.id);
    const projectIds = new Set([
      ...descriptionProjectIds,
      ...pages.rows.filter((page) => hasAttachmentReference(`${page.content || ''} ${page.content_doc || ''}`, id)).map((page) => page.project_id),
      ...projectComments.rows.filter((comment) => hasAttachmentReference(comment.text, id)).map((comment) => comment.project_id),
      ...projectHistory.rows.filter((history) => hasAttachmentReference(history.changes, id)).map((history) => history.project_id),
    ]);
    if (new Set(descriptionProjectIds).size !== 1 || projectIds.size !== 1) continue;
    if (projectContent.some((content) => hasUnrewritableAttachmentReference(content, id)
      || hasAmbiguousAttachmentReference(content))) continue;
    if (privateContent.some((content) => hasAttachmentReference(content, id)
      || hasUnrewritableAttachmentReference(content, id) || hasAmbiguousAttachmentReference(content))) continue;

    await tx.query(
      "UPDATE attachments SET project_id = $1, scope_type = 'project' WHERE id = $2",
      [descriptionProjectIds[0], id]
    );
  }
  await rotateLegacyProjectAttachmentUrls(tx);
};

/** @param {object} tx @returns {Promise<string[]>} Private-resource text fields. */
async function loadPrivateContent(tx) {
  const content = [];
  for (const [table, column] of [
    ['tasks', 'note'], ['subtasks', 'note'], ['comments', 'text'], ['days', 'notes'], ['day_extras', 'title'],
  ]) {
    const rows = await tx.query(`SELECT ${column} AS content FROM ${table}`);
    content.push(...rows.rows.map((row) => row.content || ''));
  }
  const history = await tx.query('SELECT snapshot::text AS snapshot, changes::text AS changes FROM task_history');
  for (const row of history.rows) content.push(row.snapshot || '', row.changes || '');
  return content;
}

/** @param {unknown} content @param {string} id @returns {boolean} Whether content references this attachment URL. */
function hasAttachmentReference(content, id) {
  return countAttachmentReferences(normalizeReferenceText(content), id) > 0;
}

/** @param {unknown} content @param {string} id @returns {boolean} Whether a reference cannot be rewritten by migration 022. */
function hasUnrewritableAttachmentReference(content, id) {
  const canonicalCount = countCanonicalReferences(content, id);
  return countAttachmentReferences(normalizeReferenceText(content), id) !== canonicalCount
    || countRotatorMatches(content, id) !== canonicalCount;
}

/** @param {unknown} content @param {string} id @returns {number} Number of URL path references. */
function countAttachmentReferences(content, id) {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...String(content || '').matchAll(new RegExp(`/api/attachments/${escapedId}(?=$|[^A-Za-z0-9_-])`, 'gi'))].length;
}

/** @param {unknown} content @param {string} id @returns {number} Raw paths migration 022 replaces verbatim. */
function countCanonicalReferences(content, id) {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...String(content || '').matchAll(new RegExp(`/api/attachments/${escapedId}(?=$|[^A-Za-z0-9_-])`, 'g'))].length;
}

/** @param {unknown} content @param {string} id @returns {number} Prefix matches replaced verbatim by migration 022. */
function countRotatorMatches(content, id) {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...String(content || '').matchAll(new RegExp(`/api/attachments/${escapedId}`, 'g'))].length;
}

/** @param {unknown} content @returns {boolean} Whether encoded entity text makes a private URL ambiguous. */
function hasAmbiguousAttachmentReference(content) {
  const normalized = normalizeReferenceText(content);
  return /\/api\/attachments\/[^\s"'<>]*&[a-z][a-z0-9]+;?/i.test(normalized);
}

/** @param {unknown} value @returns {string} HTML-entity and percent-decoded text. */
function normalizeReferenceText(value) {
  return String(value || '')
    .replace(/&sol;/gi, '/')
    .replace(/&bsol;/gi, '/')
    .replace(/&lowbar;/gi, '_')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n')
    .replace(/&#(?:x([0-9a-f]{1,6})|([0-9]{1,7}));?/gi, (entity, hex, decimal) => {
      const codePoint = Number.parseInt(hex || decimal, hex ? 16 : 10);
      return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : entity;
    })
    .replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\/g, '/')
    .replace(/[\u0009\u000a\u000d]/g, '');
}
