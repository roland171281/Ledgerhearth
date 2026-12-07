'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Attachments: Upload, Abruf, Content-Type, Isolation und Fehlerfälle', async () => {
  // Attachments werden als BLOB in der DB gespeichert und per user_id isoliert ausgeliefert.
  // Fehler hier würden entweder Datenlecks oder kaputte Bilder im Frontend bedeuten.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    const bob = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
    await srv.store.createUser({ username: 'bob', password: 'geheimbob' });
    await bob('POST', '/api/auth/login', { username: 'bob', password: 'geheimbob' });

    // Gültiger Upload (kleines PNG-ähnliches Payload) liefert ID + URL.
    const payload = Buffer.from('fake-png-bytes').toString('base64');
    const up = await alice('POST', '/api/attachments', { mime: 'image/png', base64: payload, filename: 'shot.png' });
    assert.equal(up.status, 201);
    assert.match(up.data.id, /^att/);
    assert.equal(up.data.url, `/api/attachments/${up.data.id}`);
    assert.equal(up.data.mime, 'image/png');

    // Abruf liefert die Originalbytes und den korrekten Content-Type.
    const got = await alice('GET', up.data.url);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.equal(Buffer.from(got.data).toString(), 'fake-png-bytes');

    // Sicherheitsheader: Attachment darf nicht als aktive Seite interpretiert werden.
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    assert.match(got.headers.get('content-security-policy') || '', /default-src 'none'/);

    // Isolation: anderer User bekommt 404 (kein Leak, auch keine Existenzbestätigung).
    const bobGot = await bob('GET', up.data.url);
    assert.equal(bobGot.status, 404);

    // Ungültiger MIME-Type wird abgelehnt.
    const badMime = await alice('POST', '/api/attachments', { mime: 'application/pdf', base64: payload });
    assert.equal(badMime.status, 400);
    assert.match(String(badMime.data.error), /Nicht unterstützter Bildtyp/);

    // Leere Daten werden abgelehnt.
    const empty = await alice('POST', '/api/attachments', { mime: 'image/png', base64: '' });
    assert.equal(empty.status, 400);

    // Unbekannte Attachment-ID => 404.
    const missing = await alice('GET', '/api/attachments/att_gibt_es_nicht');
    assert.equal(missing.status, 404);
  } finally {
    await srv.close();
  }
});
