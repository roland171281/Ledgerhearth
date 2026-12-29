'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient, createLoggedInClient } = require('./helpers/test-server');

test('Attachments: Upload, Abruf, Content-Type, Isolation und Fehlerfälle', async () => {
  // Attachments are stored as BLOBs in the DB and served isolated by user_id.
  // Bugs here would mean either data leaks or broken images in the frontend.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    const bob = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
    await srv.store.createUser({ username: 'bob', password: 'geheimbob' });
    await bob('POST', '/api/auth/login', { username: 'bob', password: 'geheimbob' });

    // Valid upload (small PNG-like payload) returns ID + URL.
    const payload = Buffer.from('fake-png-bytes').toString('base64');
    const up = await alice('POST', '/api/attachments', { mime: 'image/png', base64: payload, filename: 'shot.png' });
    assert.equal(up.status, 201);
    assert.match(up.data.id, /^att/);
    assert.equal(up.data.url, `/api/attachments/${up.data.id}`);
    assert.equal(up.data.mime, 'image/png');
    const generatedName = await alice('POST', '/api/attachments', { mime: 'image/png', base64: payload });
    assert.equal(generatedName.status, 201);
    assert.match(generatedName.data.filename, /^img-\d+\.png$/);

    // Fetching returns the original bytes and the correct Content-Type.
    const got = await alice('GET', up.data.url);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.equal(got.headers.get('cache-control'), 'private, no-store');
    assert.equal(Buffer.from(got.data).toString(), 'fake-png-bytes');

    // Security headers: an attachment must not be interpreted as an active page.
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    assert.match(got.headers.get('content-security-policy') || '', /default-src 'none'/);

    // Isolation: another user gets 404 (no leak, not even existence confirmation).
    const bobGot = await bob('GET', up.data.url);
    assert.equal(bobGot.status, 404);

    // Invalid MIME type is rejected.
    const badMime = await alice('POST', '/api/attachments', { mime: 'application/pdf', base64: payload });
    assert.equal(badMime.status, 400);
    assert.equal(badMime.data.code, 'UNSUPPORTED_MEDIA_TYPE');
    assert.match(String(badMime.data.error), /Unsupported image type/);
    const missingMime = await alice('POST', '/api/attachments', { base64: payload });
    assert.equal(missingMime.status, 400);
    assert.equal(missingMime.data.code, 'UNSUPPORTED_MEDIA_TYPE');
    const stored = await srv.db.query('SELECT COUNT(*)::int AS count FROM attachments WHERE user_id = $1', [
      (await srv.store.getUserByUsername('alice')).id,
    ]);
    assert.equal(stored.rows[0].count, 2, 'invalid MIME requests must not create attachment rows');
    const aliceId = (await srv.store.getUserByUsername('alice')).id;
    await srv.db.query(
      'INSERT INTO attachments (id, user_id, filename, mime, data, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
      ['att_legacy_unclassified', aliceId, 'old.png', 'image/png', Buffer.from('old'), new Date().toISOString()]
    );
    assert.equal((await alice('GET', '/api/attachments/att_legacy_unclassified')).status, 404,
      'legacy attachments remain unavailable until their resource scope is verified');
    await assert.rejects(() => srv.db.query(
      "UPDATE attachments SET scope_type = 'task' WHERE id = $1", ['att_legacy_unclassified']
    ), 'task attachment scope requires a task_id');

    // Empty data is rejected.
    const empty = await alice('POST', '/api/attachments', { mime: 'image/png', base64: '' });
    assert.equal(empty.status, 400);

    // Unknown attachment ID => 404.
    const missing = await alice('GET', '/api/attachments/att_gibt_es_nicht');
    assert.equal(missing.status, 404);
    assert.equal((await alice('GET', '/api/attachments')).status, 404, 'unmatched attachment routes fall through');
  } finally {
    await srv.close();
  }
});

test('Authorization matrix: administrators cannot read or upload project attachments without membership', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const admin = createCookieClient(srv.baseUrl);
  assert.equal((await admin('POST', '/api/auth/setup', { username: 'admin', password: 'secret' })).status, 201);
  const owner = (await createLoggedInClient(srv, { username: 'owner', password: 'secret' })).client;
  const project = (await owner('POST', '/api/projects', { name: 'Private attachment project' })).data;
  const payload = Buffer.from('project-owned-image').toString('base64');
  const uploaded = await owner('POST', '/api/attachments', {
    mime: 'image/png', base64: payload, projectId: project.id,
  });
  assert.equal(uploaded.status, 201);
  assert.equal((await owner('GET', uploaded.data.url)).status, 200);
  const deniedRead = await admin('GET', uploaded.data.url);
  assert.equal(deniedRead.status, 404);
  assert.equal(deniedRead.data.code, 'NOT_FOUND');
  const deniedUpload = await admin('POST', '/api/attachments', {
    mime: 'image/png', base64: payload, projectId: project.id,
  });
  assert.equal(deniedUpload.status, 404);
  assert.equal(deniedUpload.data.code, 'NOT_FOUND');
  const rows = await srv.db.query('SELECT id FROM attachments WHERE project_id = $1', [project.id]);
  assert.deepEqual(rows.rows.map((row) => row.id), [uploaded.data.id]);
});
