'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('History/Trash: Revisionen, Koaleszenz, Restore und Papierkorb', async () => {
  // History ist das Sicherheitsnetz vorm Refactor: jeder Stand muss rekonstruierbar bleiben.
  const srv = await startTestServer();
  try {
    const alice = createCookieClient(srv.baseUrl);
    await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });

    const created = await alice('POST', '/api/tasks', { title: 'V1', list: 'inbox', priority: 3, tags: ['A'] });
    const taskId = created.data.id;

    // Zwei schnelle Textänderungen => koalesziert in eine Update-Revision (kein Tipp-Spam).
    await alice('PATCH', `/api/tasks/${taskId}`, { title: 'V2' });
    await alice('PATCH', `/api/tasks/${taskId}`, { title: 'V3' });

    // Strukturelle Änderung (Liste/Priority) erzeugt eigene Revision.
    await alice('PATCH', `/api/tasks/${taskId}`, { list: 'working', prevList: 'inbox', priority: 1, note: '<p>x</p>' });

    const hist = await alice('GET', `/api/tasks/${taskId}/history`);
    assert.equal(hist.status, 200);
    const revs = hist.data.history.map((h) => h.rev);
    assert.deepEqual(revs, [...revs].sort((a, b) => b - a)); // neueste zuerst
    const rev2 = hist.data.history.find((h) => h.rev === 2);
    assert.ok(rev2);
    assert.equal(rev2.changes.title.old, 'V1');
    assert.equal(rev2.changes.title.new, 'V3');

    // Restore auf Rev 2 stellt alte Felder wieder her (Liste/Prio zurück).
    const restored = await alice('POST', `/api/tasks/${taskId}/restore`, { rev: 2 });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.title, 'V3');
    assert.equal(restored.data.list, 'inbox');
    assert.equal(restored.data.priority, 3);

    // Restore erzeugt selbst eine neue Revision (Audit-Trail bleibt vollständig).
    const histAfterRestore = await alice('GET', `/api/tasks/${taskId}/history`);
    const newest = histAfterRestore.data.history[0];
    assert.equal(newest.action, 'restore');

    // Delete -> landet im Trash, kann wiederhergestellt werden.
    const del = await alice('DELETE', `/api/tasks/${taskId}`);
    assert.equal(del.status, 200);
    const trash = await alice('GET', '/api/trash');
    assert.equal(trash.status, 200);
    assert.equal(trash.data.deleted.length, 1);
    assert.equal(trash.data.deleted[0].taskId, taskId);

    const restoreDeleted = await alice('POST', `/api/tasks/${taskId}/restore`, { rev: trash.data.deleted[0].rev });
    assert.equal(restoreDeleted.status, 200);
    assert.equal(restoreDeleted.data.id, taskId);

    // Task ist wieder da.
    const got = await alice('GET', `/api/tasks/${taskId}`);
    assert.equal(got.status, 200);

    // Unbekannte Revision => 404.
    const badRestore = await alice('POST', `/api/tasks/${taskId}/restore`, { rev: 9999 });
    assert.equal(badRestore.status, 404);
  } finally {
    await srv.close();
  }
});
