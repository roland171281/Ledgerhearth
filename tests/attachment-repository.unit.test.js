'use strict';

/** Attachment repository persistence defaults and query-shape tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAttachmentRepo } = require('../server/repositories/attachment-repo');

test('attachment repository applies storage defaults and persists project scope', async () => {
  const inserts = [];
  const db = { async query(sql, params) {
    if (sql.startsWith('INSERT INTO attachments')) {
      inserts.push(params);
      return { rows: [] };
    }
    throw new Error(`Unexpected attachment repository query: ${sql}`);
  } };
  const repo = createAttachmentRepo(db);

  const defaulted = await repo.saveAttachment('u1', { buffer: Buffer.from('default') });
  assert.equal(defaulted.filename, defaulted.id);
  assert.equal(defaulted.mime, 'application/octet-stream');
  assert.equal(inserts[0][3], defaulted.id);
  assert.equal(inserts[0][4], 'application/octet-stream');
  assert.equal(inserts[0][2], null);

  const explicit = await repo.saveAttachment('u1', {
    filename: 'image.png', mime: 'image/png', buffer: Buffer.from('image'), projectId: 'p1',
  });
  assert.equal(explicit.filename, 'image.png');
  assert.equal(explicit.mime, 'image/png');
  assert.equal(inserts[1][2], 'p1');
});
