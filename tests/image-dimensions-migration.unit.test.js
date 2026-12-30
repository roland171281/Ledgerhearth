/** Regression coverage for legacy attachment dimension migration. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');

test('025_attachment_image_dimensions backfills attachment metadata and existing HTML', async () => {
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  try {
    await db.initSchema();
    await db.query('ALTER TABLE attachments DROP CONSTRAINT attachments_image_dimensions_check');
    await db.query('ALTER TABLE attachments DROP COLUMN width, DROP COLUMN height');
    await db.query("DELETE FROM schema_migrations WHERE id = '025_attachment_image_dimensions'");
    const store = createStore(db);
    const owner = await store.createUser({ username: 'image-dimensions-owner', password: 'secret' });
    const project = await store.createProject(owner.id, { id: 'image-dimensions-project', name: 'Image dimensions' });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jgJcAAAAASUVORK5CYII=', 'base64');
    await db.query(
      'INSERT INTO attachments (id, user_id, filename, mime, data, created_at) VALUES ($1, $2, $3, $4, $5, NOW())',
      ['legacy-dimension-image', owner.id, 'legacy.png', 'image/png', png]
    );
    await db.query('UPDATE projects SET description = $1 WHERE id = $2',
      ['<p><img src="/api/attachments/legacy-dimension-image"></p>', project.id]);

    const migrate = require('../server/db/migrations/025_attachment_image_dimensions');
    await db.transaction((tx) => migrate(tx));
    const attachment = await db.query('SELECT width, height FROM attachments WHERE id = $1', ['legacy-dimension-image']);
    assert.deepEqual(attachment.rows[0], { width: 1, height: 1 });
    await assert.rejects(() => db.query(
      'UPDATE attachments SET width = 1, height = NULL WHERE id = $1', ['legacy-dimension-image']
    ), /attachments_image_dimensions_check/);
    const description = await db.query('SELECT description FROM projects WHERE id = $1', [project.id]);
    assert.match(description.rows[0].description, /width="1" height="1"/);
  } finally {
    await db.close();
  }
});
