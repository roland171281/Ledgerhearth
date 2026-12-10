'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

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

    // Fetching returns the original bytes and the correct Content-Type.
    const got = await alice('GET', up.data.url);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/png');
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
    assert.match(String(badMime.data.error), /Unsupported image type/);

    // Empty data is rejected.
    const empty = await alice('POST', '/api/attachments', { mime: 'image/png', base64: '' });
    assert.equal(empty.status, 400);

    // Unknown attachment ID => 404.
    const missing = await alice('GET', '/api/attachments/att_gibt_es_nicht');
    assert.equal(missing.status, 404);
  } finally {
    await srv.close();
  }
});
