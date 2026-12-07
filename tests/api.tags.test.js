'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Tags: create, rename/merge, delete und Normalisierung', async () => {
  // Tags sind geteilt über Tasks/Filter; Umbenennen/Merge muss referenziell konsistent bleiben.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });

    // Tag anlegen.
    const c1 = await alice('POST', '/api/tags', { name: 'Arbeit' });
    assert.equal(c1.status, 201);
    assert.equal(c1.data.name, 'Arbeit');

    // Duplikat (case-insensitiv) darf nicht doppelt erscheinen.
    await alice('POST', '/api/tags', { name: 'arbeit' });
    const t1 = await alice('POST', '/api/tasks', { title: 'T1', tags: ['Arbeit'] });
    assert.deepEqual(t1.data.tags, ['Arbeit']);

    // Merge: 'Job' -> 'Arbeit' führt Tags zusammen und Tasks behalten kanonischen Namen.
    await alice('POST', '/api/tags', { name: 'Job' });
    const t2 = await alice('POST', '/api/tasks', { title: 'T2', tags: ['Job'] });
    const merge = await alice('PATCH', `/api/tags/${encodeURIComponent('Job')}`, { name: 'Arbeit' });
    assert.equal(merge.status, 200);

    const t2after = await alice('GET', `/api/tasks/${t2.data.id}`);
    assert.deepEqual(t2after.data.tags, ['Arbeit']);

    // Rename (echte Umbenennung) ändert den Namen.
    const ren = await alice('PATCH', `/api/tags/${encodeURIComponent('Arbeit')}`, { name: 'Beruf' });
    assert.equal(ren.status, 200);
    const t1after = await alice('GET', `/api/tasks/${t1.data.id}`);
    assert.deepEqual(t1after.data.tags, ['Beruf']);

    // Löschen entfernt Tag aus Task-Zuordnung.
    const del = await alice('DELETE', `/api/tags/${encodeURIComponent('Beruf')}`);
    assert.equal(del.status, 200);
    const t1gone = await alice('GET', `/api/tasks/${t1.data.id}`);
    assert.deepEqual(t1gone.data.tags, []);

    // Unbekannter Tag => 404.
    const delMissing = await alice('DELETE', `/api/tags/${encodeURIComponent('Nope')}`);
    assert.equal(delMissing.status, 404);
  } finally {
    await srv.close();
  }
});
