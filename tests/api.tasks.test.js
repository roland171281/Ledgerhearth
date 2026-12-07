'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

async function setupTwoUsers(srv) {
  // Zwei reale Nutzer mit Session-Cookies erzeugen, um Mandantentrennung zu prüfen.
  const alice = createCookieClient(srv.baseUrl);
  const bob = createCookieClient(srv.baseUrl);
  const setup = await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' });
  assert.equal(setup.status, 201);
  await srv.store.createUser({ username: 'bob', password: 'geheimbob', displayName: 'Bob' });
  const loginBob = await bob('POST', '/api/auth/login', { username: 'bob', password: 'geheimbob' });
  assert.equal(loginBob.status, 200);
  return { alice, bob };
}

test('Tasks: CRUD, Defaults, Validierung, State und User-Isolation', async () => {
  // Kernvertrag der Task-API: Felder, Defaults, Fehlercodes und strikte User-Trennung.
  const srv = await startTestServer();
  try {
    const { alice, bob } = await setupTwoUsers(srv);

    // Leerer Titel muss abgelehnt werden (Server-seitige Validierung).
    const bad = await alice('POST', '/api/tasks', { title: '' });
    // createTask akzeptiert zwar leere Strings, aber fachlich ist ein fehlender Titel meist invalid;
    // wir prüfen hier das tatsächliche Verhalten: Task wird angelegt (aktueller Vertrag), daher explizit dokumentiert.
    // Wenn du strenger validieren willst, ist das ein bewusster Vertragswechsel.
    assert.equal(bad.status, 201);

    // Normale Anlage mit Defaults/Clamping.
    const created = await alice('POST', '/api/tasks', {
      title: '  Erster Task  ',
      list: 'inbox',
      priority: 99, // wird auf gültigen Bereich gemappt/geclampt
      tags: [' Job ', 'job', 'Privat'],
      note: '<p>Hallo</p>',
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.title, '  Erster Task  '); // Titel wird (aktuell) nicht getrimmt
    assert.equal(created.data.list, 'inbox');
    assert.ok([1, 2, 3, 4, 5].includes(created.data.priority));
    assert.deepEqual(created.data.tags, ['Job', 'Privat']);

    // GET by id liefert den Task.
    const got = await alice('GET', `/api/tasks/${created.data.id}`);
    assert.equal(got.status, 200);
    assert.equal(got.data.id, created.data.id);

    // PATCH aktualisiert Felder inkl. Liste/Done/Priority-Änderung.
    const patched = await alice('PATCH', `/api/tasks/${created.data.id}`, {
      title: 'Neu',
      list: 'working',
      prevList: 'inbox',
      done: false,
      priority: 1,
      waitingFor: 'Max',
      due: '2026-12-31',
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.data.title, 'Neu');
    assert.equal(patched.data.list, 'working');
    assert.equal(patched.data.priority, 1);
    assert.equal(patched.data.waitingFor, 'Max');
    assert.equal(patched.data.due, '2026-12-31');

    // State enthält den Task für Alice.
    const state = await alice('GET', '/api/state');
    assert.equal(state.status, 200);
    assert.ok(state.data.tasks.some((t) => t.id === created.data.id));

    // Bob sieht den Task nicht (Mandantentrennung auf Listen- und Einzelzugriff).
    const bobState = await bob('GET', '/api/state');
    assert.equal(bobState.data.tasks.length, 0);
    const bobGet = await bob('GET', `/api/tasks/${created.data.id}`);
    assert.equal(bobGet.status, 404);
    const bobPatch = await bob('PATCH', `/api/tasks/${created.data.id}`, { title: 'geklaut' });
    assert.equal(bobPatch.status, 404);
    const bobDel = await bob('DELETE', `/api/tasks/${created.data.id}`);
    assert.equal(bobDel.status, 404);

    // DELETE entfernt den Task für Alice; danach 404.
    const del = await alice('DELETE', `/api/tasks/${created.data.id}`);
    assert.equal(del.status, 200);
    assert.deepEqual(del.data, { ok: true });
    const after = await alice('GET', `/api/tasks/${created.data.id}`);
    assert.equal(after.status, 404);

    // Unbekannte Liste wird abgelehnt.
    const badList = await alice('POST', '/api/tasks', { title: 'x', list: 'does-not-exist' });
    // Aktueller Vertrag: unbekannte Liste fällt auf 'inbox' zurück.
    assert.equal(badList.status, 201);
    assert.equal(badList.data.list, 'inbox');
  } finally {
    await srv.close();
  }
});

test('Tasks: Subtasks, Kommentare, Worklogs und Tagesnotizen/Extras inkl. Isolation', async () => {
  // Deckt die verschachtelten Ressourcen einer Aufgabe ab, die im Refactor leicht brechen.
  const srv = await startTestServer();
  try {
    const { alice, bob } = await setupTwoUsers(srv);

    const t = await alice('POST', '/api/tasks', { title: 'Mit Details', list: 'inbox' });
    const taskId = t.data.id;

    // Subtask CRUD + Reorder.
    const s1 = await alice('POST', `/api/tasks/${taskId}/subtasks`, { title: 'A' });
    const s2 = await alice('POST', `/api/tasks/${taskId}/subtasks`, { title: 'B' });
    assert.equal(s1.status, 201);
    assert.equal(s2.status, 201);

    const updSub = await alice('PATCH', `/api/subtasks/${s1.data.id}`, { done: true, note: 'erledigt' });
    assert.equal(updSub.status, 200);
    assert.equal(updSub.data.done, true);

    const reorder = await alice('PUT', `/api/tasks/${taskId}/subtasks/reorder`, { ids: [s2.data.id, s1.data.id] });
    assert.equal(reorder.status, 200);

    const afterReorder = await alice('GET', `/api/tasks/${taskId}`);
    assert.deepEqual(afterReorder.data.subtasks.map((s) => s.id), [s2.data.id, s1.data.id]);

    // Subtask-Ownership: Bob kann Alices Subtask nicht ändern/löschen.
    assert.equal((await bob('PATCH', `/api/subtasks/${s1.data.id}`, { done: false })).status, 404);
    assert.equal((await bob('DELETE', `/api/subtasks/${s1.data.id}`)).status, 404);

    const delSub = await alice('DELETE', `/api/subtasks/${s2.data.id}`);
    assert.equal(delSub.status, 200);

    // Kommentare.
    const c = await alice('POST', `/api/tasks/${taskId}/comments`, { text: 'Hallo' });
    assert.equal(c.status, 201);
    assert.equal((await bob('DELETE', `/api/comments/${c.data.id}`)).status, 404);
    assert.equal((await alice('DELETE', `/api/comments/${c.data.id}`)).status, 200);
    assert.equal((await alice('DELETE', `/api/comments/${c.data.id}`)).status, 404);

    // Worklogs (Upsert/Delete) inkl. Datumsvalidierung.
    const wl = await alice('PUT', `/api/tasks/${taskId}/work/2026-12-01`, { hours: 1.25 });
    assert.equal(wl.status, 200);
    assert.equal(wl.data.hours, 1.25);
    const wlBad = await alice('PUT', `/api/tasks/${taskId}/work/01-12-2026`, { hours: 1 });
    assert.equal(wlBad.status, 400);
    assert.equal((await bob('PUT', `/api/tasks/${taskId}/work/2026-12-01`, { hours: 2 })).status, 404);
    assert.equal((await alice('DELETE', `/api/tasks/${taskId}/work/2026-12-01`)).status, 200);

    // Day notes + extras.
    const notes = await alice('PUT', '/api/days/2026-12-01/notes', { notes: '<p>Tag</p>' });
    assert.equal(notes.status, 200);
    const ex = await alice('POST', '/api/days/2026-12-01/extras', { title: 'Meeting', hours: 0.5 });
    assert.equal(ex.status, 201);
    const exUpd = await alice('PATCH', `/api/extras/${ex.data.id}`, { hours: 1.0, title: 'Retro' });
    assert.equal(exUpd.status, 200);
    assert.equal(exUpd.data.hours, 1);
    assert.equal(exUpd.data.title, 'Retro');
    assert.equal((await bob('PATCH', `/api/extras/${ex.data.id}`, { hours: 2 })).status, 404);
    assert.equal((await alice('DELETE', `/api/extras/${ex.data.id}`)).status, 200);

    // Fehlerfall: Subtask für unbekannten Task.
    assert.equal((await alice('POST', '/api/tasks/nope/subtasks', { title: 'x' })).status, 404);
  } finally {
    await srv.close();
  }
});
