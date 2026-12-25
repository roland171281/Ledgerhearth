'use strict';

/** One-time legacy attachment URL rotation migration. */
const { randomUUID } = require('crypto');

/**
 * Rotate legacy project attachment IDs and every persisted reference in one transaction.
 * @param {{ query: Function }} tx Transaction-scoped database client.
 * @returns {Promise<void>} Resolves after all URL references and IDs are updated.
 * @throws {Error} Propagates database failures so the migration transaction rolls back.
 */
module.exports = async function rotateLegacyProjectAttachmentUrls(tx) {
  const rows = await tx.query(
    "SELECT id FROM attachments WHERE scope_type = 'project' AND url_rotated_at IS NULL ORDER BY id"
  );
  for (const { id } of rows.rows) {
    const newId = `att_${randomUUID().replaceAll('-', '')}`;
    await replaceAttachmentReferences(tx, id, newId);
    await tx.query(
      'UPDATE attachments SET id = $1, url_rotated_at = NOW() WHERE id = $2', [newId, id]
    );
  }
};

/** @param {object} tx @param {string} oldId @param {string} newId @returns {Promise<void>} */
async function replaceAttachmentReferences(tx, oldId, newId) {
  const from = `/api/attachments/${encodeURIComponent(oldId)}`;
  const to = `/api/attachments/${encodeURIComponent(newId)}`;
  await updateTextReferences(tx, 'tasks', 'note', from, to);
  await updateTextReferences(tx, 'subtasks', 'note', from, to);
  await updateTextReferences(tx, 'comments', 'text', from, to);
  await updateTextReferences(tx, 'project_comments', 'text', from, to);
  await updateTextReferences(tx, 'projects', 'description', from, to);
  await updateTextReferences(tx, 'days', 'notes', from, to);
  await updateTextReferences(tx, 'day_extras', 'title', from, to);
  await updateTextReferences(tx, 'project_pages', 'content', from, to);
  await updateJsonReferences(tx, 'project_pages', 'content_doc', from, to);
  await updateJsonReferences(tx, 'project_history', 'changes', from, to);
  await updateJsonReferences(tx, 'task_history', 'snapshot', from, to);
  await updateJsonReferences(tx, 'task_history', 'changes', from, to);
}

/** @param {object} tx @param {string} table @param {string} column @param {string} from @param {string} to @returns {Promise<void>} */
async function updateTextReferences(tx, table, column, from, to) {
  await tx.query(
    `UPDATE ${table} SET ${column} = REPLACE(${column}, $1, $2) WHERE POSITION($1 IN ${column}) > 0`,
    [from, to]
  );
}

/** @param {object} tx @param {string} table @param {string} column @param {string} from @param {string} to @returns {Promise<void>} */
async function updateJsonReferences(tx, table, column, from, to) {
  await tx.query(
    `UPDATE ${table} SET ${column} = REPLACE(${column}::text, $1, $2)::jsonb
     WHERE ${column} IS NOT NULL AND POSITION($1 IN ${column}::text) > 0`,
    [from, to]
  );
}
