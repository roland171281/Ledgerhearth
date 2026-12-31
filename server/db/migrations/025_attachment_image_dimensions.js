/** Persist intrinsic attachment dimensions and repair existing image markup. */
'use strict';

const { readImageDimensions, isValidImageDimensions, addAttachmentImageDimensions } = require('../../services/image-dimensions');

const CONTENT_FIELDS = [
  ['tasks', 'id', 'note'], ['subtasks', 'id', 'note'], ['comments', 'id', 'text'],
  ['project_comments', 'id', 'text'], ['projects', 'id', 'description'],
  ['project_pages', 'id', 'content'], ['day_extras', 'id', 'title'],
];

/** Add image dimensions to attachment rows and existing rich-text references. */
module.exports = async function migrateAttachmentImageDimensions(tx) {
  await tx.exec(`
    ALTER TABLE attachments ADD COLUMN width INTEGER;
    ALTER TABLE attachments ADD COLUMN height INTEGER;
    ALTER TABLE attachments ADD CONSTRAINT attachments_image_dimensions_check CHECK (
      (width IS NULL AND height IS NULL) OR
      (width IS NOT NULL AND height IS NOT NULL AND width BETWEEN 1 AND 100000 AND
       height BETWEEN 1 AND 100000 AND width::BIGINT * height <= 100000000)
    );
  `);

  const dimensions = await backfillAttachmentRows(tx);
  for (const [table, key, column] of CONTENT_FIELDS) {
    await backfillContentField(tx, table, key, column, dimensions);
  }
  await backfillDayNotes(tx, dimensions);
};

async function backfillAttachmentRows(tx) {
  const dimensions = new Map();
  let afterId = '';
  while (true) {
    const result = await tx.query(
      'SELECT id, data FROM attachments WHERE id > $1 ORDER BY id LIMIT 100', [afterId]
    );
    if (!result.rows.length) break;
    for (const row of result.rows) {
      afterId = row.id;
      const size = readImageDimensions(row.data);
      if (!size || !isValidImageDimensions(size.width, size.height)) continue;
      dimensions.set(row.id, size);
      await tx.query('UPDATE attachments SET width = $1, height = $2 WHERE id = $3',
        [size.width, size.height, row.id]);
    }
  }
  return dimensions;
}

async function backfillContentField(tx, table, key, column, dimensions) {
  const result = await tx.query(
    `SELECT ${key} AS row_key, ${column} AS content FROM ${table} WHERE POSITION('/api/attachments/' IN ${column}) > 0`
  );
  for (const row of result.rows) {
    const content = withAttachmentDimensions(row.content, dimensions);
    if (content !== row.content) {
      await tx.query(`UPDATE ${table} SET ${column} = $1 WHERE ${key} = $2`, [content, row.row_key]);
    }
  }
}

async function backfillDayNotes(tx, dimensions) {
  const result = await tx.query(
    "SELECT user_id, work_date, notes FROM days WHERE POSITION('/api/attachments/' IN notes) > 0"
  );
  for (const row of result.rows) {
    const notes = withAttachmentDimensions(row.notes, dimensions);
    if (notes !== row.notes) {
      await tx.query('UPDATE days SET notes = $1 WHERE user_id = $2 AND work_date = $3',
        [notes, row.user_id, row.work_date]);
    }
  }
}

function withAttachmentDimensions(content, dimensions) {
  return String(content || '').replace(/<img\b[^>]*>/gi, (tag) => {
    const source = tag.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const target = source && (source[1] || source[2] || source[3]).match(/^\/api\/attachments\/([^?#]+)$/);
    if (!target) return tag;
    let id;
    try { id = decodeURIComponent(target[1]); } catch { return tag; }
    const size = dimensions.get(id);
    return size ? addAttachmentImageDimensions(tag, id, size.width, size.height) : tag;
  });
}
