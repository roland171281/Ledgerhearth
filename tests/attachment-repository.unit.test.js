'use strict';

/** Attachment repository persistence defaults and query-shape tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAttachmentRepo } = require('../server/repositories/attachment-repo');

test('attachment repository applies storage defaults and persists project scope', async () => {
  const inserts = [];
  const db = { async transaction(fn) { return fn(this); }, async query(sql, params) {
    if (sql.startsWith('INSERT INTO attachments')) {
      inserts.push(params);
      return { rows: [] };
    }
    throw new Error(`Unexpected attachment repository query: ${sql}`);
  } };
  const access = {
    async lockProjectTx() {},
    async roleFor() { return 'editor'; },
    async taskRow() { return { project_id: 'p1' }; },
    async canEditTask() { return true; },
  };
  const repo = createAttachmentRepo(db, { access, async lockTaskAccessTx() {} });

  const defaulted = await repo.saveAttachment('u1', { buffer: Buffer.from('default') });
  assert.equal(defaulted.filename, defaulted.id);
  assert.equal(defaulted.mime, 'application/octet-stream');
  assert.equal(inserts[0][0], defaulted.id);
  assert.equal(inserts[0][6], 'application/octet-stream');
  assert.equal(inserts[0][2], null);
  assert.equal(inserts[0][3], null);
  assert.equal(inserts[0][4], 'personal');

  const explicit = await repo.saveAttachment('u1', {
    filename: 'image.png', mime: 'image/png', buffer: Buffer.from('image'), projectId: 'p1',
  });
  assert.equal(explicit.filename, 'image.png');
  assert.equal(explicit.mime, 'image/png');
  assert.equal(inserts[1][2], 'p1');
  assert.equal(inserts[1][4], 'project');

  await repo.saveAttachment('u1', {
    filename: 'task.png', mime: 'image/png', buffer: Buffer.from('task'), projectId: 'p1', taskId: 't1',
  });
  assert.equal(inserts[2][2], null, 'task-bound attachments follow the task, not its current project');
  assert.equal(inserts[2][3], 't1');
  assert.equal(inserts[2][4], 'task');
});

test('attachment repository requires injected authorization for task and project scopes', async () => {
  const repo = createAttachmentRepo({});
  await assert.rejects(() => repo.saveAttachment('u1', { taskId: 't1' }),
    /Task attachment authorization is unavailable/);
  await assert.rejects(() => repo.saveAttachment('u1', { projectId: 'p1' }),
    /Project attachment authorization is unavailable/);
});
