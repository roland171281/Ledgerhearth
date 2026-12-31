'use strict';

/** Attachment repository persistence defaults and query-shape tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAttachmentRepo } = require('../server/repositories/attachment-repo');

test('attachment repository applies storage defaults and persists project scope', async () => {
  const inserts = [];
  const checks = [];
  const locks = [];
  const events = [];
  let allowUpload = true;
  let allowRead = true;
  let attachmentRow = null;
  let attachmentData = null;
  const db = { async transaction(fn) { return fn(this); }, async query(sql, params) {
    if (sql.startsWith('INSERT INTO attachments')) {
      inserts.push(params);
      return { rows: [] };
    }
    if (sql.startsWith('SELECT id, user_id, scope_type')) return { rows: attachmentRow ? [attachmentRow] : [] };
    if (sql.startsWith('SELECT id, filename, mime, data')) return { rows: attachmentData ? [attachmentData] : [] };
    throw new Error(`Unexpected attachment repository query: ${sql}`);
  } };
  const policy = {
    async lockProjectTx(_tx, projectId) {
      locks.push(`project:${projectId}`);
      events.push(`lock:project:${projectId}`);
    },
    async authorize(_tx, request) {
      checks.push([request.action, request.resource.type, request.resource.id]);
      events.push(`authorize:${request.action}`);
      return request.action.endsWith('.upload') ? allowUpload : allowRead;
    },
    async taskRow() { return { project_id: 'p1' }; },
  };
  const repo = createAttachmentRepo(db, { policy, async lockTaskAccessTx(_tx, taskId, projectId) {
    locks.push(`task:${taskId}:${projectId}`);
    events.push(`lock:task:${taskId}`);
  } });

  const oversized = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jgJcAAAAASUVORK5CYII=', 'base64');
  oversized.writeUInt32BE(100001, 16);
  await assert.rejects(() => repo.saveAttachment('u1', { buffer: oversized }), {
    status: 400, code: 'VALIDATION_ERROR',
  });
  assert.equal(inserts.length, 0, 'unreasonable intrinsic dimensions are rejected before insert');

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
  assert.deepEqual(checks.slice(0, 2), [
    ['project.read', 'project', 'p1'], ['project.attachment.upload', 'project', 'p1'],
  ]);
  assert.deepEqual(locks, ['project:p1']);
  assert.deepEqual(events.slice(0, 3), [
    'lock:project:p1', 'authorize:project.read', 'authorize:project.attachment.upload',
  ]);
  allowRead = false;
  await assert.rejects(() => repo.saveAttachment('u1', {
    buffer: Buffer.from('hidden'), projectId: 'private-project',
  }), { status: 404, code: 'NOT_FOUND' });
  assert.equal(inserts.length, 2, 'unreadable project upload does not persist an attachment');
  allowRead = true;

  await repo.saveAttachment('u1', {
    filename: 'task.png', mime: 'image/png', buffer: Buffer.from('task'), projectId: 'p1', taskId: 't1',
  });
  assert.equal(inserts[2][2], null, 'task-bound attachments follow the task, not its current project');
  assert.equal(inserts[2][3], 't1');
  assert.equal(inserts[2][4], 'task');
  assert.deepEqual(checks.slice(-3), [
    ['task.read', 'task', 't1'], ['project.read', 'project', 'p1'],
    ['task.attachment.upload', 'task', 't1'],
  ]);
  assert.equal(locks.at(-1), 'task:t1:p1');
  assert.deepEqual(events.slice(-4), [
    'lock:task:t1', 'authorize:task.read', 'authorize:project.read',
    'authorize:task.attachment.upload',
  ]);
  allowUpload = false;
  await assert.rejects(() => repo.saveAttachment('u1', {
    buffer: Buffer.from('denied'), taskId: 't1', projectId: 'p1',
  }), { status: 403, code: 'FORBIDDEN' });
  assert.equal(inserts.length, 3, 'denied upload does not persist an attachment');

  assert.equal(await repo.getAttachment('u1', 'missing'), null);
  attachmentRow = { id: 'att1', user_id: 'u1', scope_type: 'personal' };
  assert.equal(await repo.getAttachment('u2', 'att1'), null, 'personal attachments remain uploader-only');
  assert.equal(await repo.getAttachment('u1', 'att1'), null, 'missing binary rows are not returned');
  attachmentData = { id: 'att1', filename: 'personal.png', mime: 'image/png', data: Buffer.from('image') };
  assert.deepEqual(await repo.getAttachment('u1', 'att1'), {
    id: 'att1', filename: 'personal.png', mime: 'image/png', data: Buffer.from('image'),
    width: null, height: null,
  });
});

test('attachment repository requires injected authorization for task and project scopes', async () => {
  assert.throws(() => createAttachmentRepo({}), /requires the authorization policy/);
  assert.throws(() => createAttachmentRepo({}, {
    policy: { authorize() {}, lockProjectTx() {} }, lockTaskAccessTx() {},
  }), /requires the authorization policy/);
});
