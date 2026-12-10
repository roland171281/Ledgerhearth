'use strict';

const { ERROR_CODES, HttpError } = require('../errors');

/** Tag registry and task↔tag links. */
function createTagRepo(db) {
  /** Ensures a tag exists for a user and returns its canonical spelling (or null). */
  async function ensureTag(q, userId, rawTag) {
    const clean = String(rawTag || '').trim();
    if (!clean) return null;
    const existing = await q.query(
      'SELECT name FROM tags WHERE user_id = $1 AND LOWER(name) = LOWER($2)',
      [userId, clean]
    );
    if (existing.rows.length > 0) return existing.rows[0].name;
    await q.query(
      'INSERT INTO tags (user_id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [userId, clean]
    );
    return clean;
  }

  async function createTag(userId, name) {
    return db.transaction((tx) => ensureTag(tx, userId, name));
  }

  async function renameOrMergeTag(userId, oldName, newName) {
    const cleanNew = String(newName || '').trim();
    if (!cleanNew) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Tag-Name darf nicht leer sein');

    return db.transaction(async (tx) => {
      const oldR = await tx.query(
        'SELECT name FROM tags WHERE user_id = $1 AND LOWER(name) = LOWER($2)',
        [userId, String(oldName || '').trim()]
      );
      if (oldR.rows.length === 0) return false;
      const oldExact = oldR.rows[0].name;

      const targetR = await tx.query(
        'SELECT name FROM tags WHERE user_id = $1 AND LOWER(name) = LOWER($2)',
        [userId, cleanNew]
      );

      if (targetR.rows.length === 0) {
        await tx.query(
          'UPDATE tags SET name = $1 WHERE user_id = $2 AND name = $3',
          [cleanNew, userId, oldExact]
        );
        return true;
      }

      const targetExact = targetR.rows[0].name;
      if (targetExact.toLowerCase() === oldExact.toLowerCase()) {
        if (targetExact !== cleanNew) {
          await tx.query(
            'UPDATE tags SET name = $1 WHERE user_id = $2 AND name = $3',
            [cleanNew, userId, oldExact]
          );
        }
        return true;
      }

      // Merge into a different existing tag.
      await tx.query(
        `INSERT INTO task_tags (user_id, task_id, tag_name)
         SELECT user_id, task_id, $1 FROM task_tags WHERE user_id = $2 AND tag_name = $3
         ON CONFLICT DO NOTHING`,
        [targetExact, userId, oldExact]
      );
      await tx.query('DELETE FROM tags WHERE user_id = $1 AND name = $2', [userId, oldExact]);
      return true;
    });
  }

  async function deleteTag(userId, name) {
    const r = await db.query(
      'DELETE FROM tags WHERE user_id = $1 AND LOWER(name) = LOWER($2)',
      [userId, String(name || '').trim()]
    );
    return r.rowCount > 0;
  }

  return { ensureTag, createTag, renameOrMergeTag, deleteTag };
}

module.exports = { createTagRepo };
