'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');
const { migrateJsonToStore } = require('../scripts/migrate-json-to-pg');

test('Migration: importiert Tasks/Extras/Tags/Attachments und schreibt appimg:// URLs um', async () => {
  // Realistic migration case: old JSON data + local attachments/ directory.
  // Important: image references must point to the new /api/attachments route.
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  await db.initSchema();
  const store = createStore(db);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-mig-'));
  try {
    // Fake image file in the old attachments folder.
    fs.writeFileSync(path.join(tmpDir, 'demo.png'), Buffer.from('png-content'));

    const user = await store.createUser({ username: 'roland', password: 'pw1234' });

    const sample = {
      tags: ['Privat', 'Arbeit', 'Unbenutzt'],
      tasks: [
        {
          id: 't_old_1',
          title: 'Altbestand',
          list: 'backlog',
          done: false,
          createdAt: '2026-11-20T10:00:00.000Z',
          note: '<p>Siehe <img src="appimg:///demo.png"></p>',
          tags: ['Arbeit'],
          priority: 7,
          workDays: ['2026-11-20'],
          workHours: { '2026-11-20': 2 },
          subtasks: [{ id: 's1', title: 'Schritt 1', done: true, note: '<img src="appimg:///demo.png">' }],
          comments: [{ id: 'c1', text: 'Erster Kommentar', createdAt: '2026-11-20T11:00:00.000Z' }],
        },
      ],
      days: {
        '2026-11-20': {
          notes: '<p>Tagesnotiz <img src="appimg:///demo.png"></p>',
          extras: [{ id: 'x1', title: 'Retro', hours: 1 }],
        },
      },
    };

    const stats1 = await migrateJsonToStore(store, db, { userId: user.id, data: sample, attachmentsDir: tmpDir });
    assert.equal(stats1.attImported, 1);
    assert.equal(stats1.tasksImported, 1);
    assert.equal(stats1.extrasImported, 1);

    // Idempotency: a second run must not duplicate anything.
    const stats2 = await migrateJsonToStore(store, db, { userId: user.id, data: sample, attachmentsDir: tmpDir });
    assert.equal(stats2.attImported, 0);
    assert.equal(stats2.tasksImported, 0);
    assert.equal(stats2.extrasImported, 0);

    const state = await store.getState(user.id);
    assert.equal(state.tasks.length, 1);
    // appimg:// must have been replaced by the new API URL.
    assert.match(state.tasks[0].note, /\/api\/attachments\/att/);
    assert.match(state.tasks[0].subtasks[0].note, /\/api\/attachments\/att/);
    assert.match(state.days['2026-11-20'].notes, /\/api\/attachments\/att/);
    // An unused tag from the registry must still be imported.
    assert.ok(state.tags.includes('Unbenutzt'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await db.close();
  }
});

test('Migration: fehlende Attachments/kaputte Referenzen brechen den Import nicht ab', async () => {
  // Robustness: old data may reference images that no longer exist.
  // Migration should still import tasks/notes (reference may then remain unchanged).
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  await db.initSchema();
  const store = createStore(db);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-mig-missing-'));
  try {
    const user = await store.createUser({ username: 'roland', password: 'pw1234' });
    const sample = {
      tags: [],
      tasks: [
        {
          id: 't_broken',
          title: 'Kaputte Referenz',
          list: 'inbox',
          note: '<p>Bild fehlt <img src="appimg:///missing.png"></p>',
          subtasks: [],
          comments: [],
        },
      ],
      days: {},
    };

    // No attachments dir with the referenced file => import must still run.
    const stats = await migrateJsonToStore(store, db, { userId: user.id, data: sample, attachmentsDir: tmpDir });
    assert.equal(stats.tasksImported, 1);
    assert.equal(stats.attImported, 0);

    const state = await store.getState(user.id);
    assert.equal(state.tasks.length, 1);
    assert.equal(state.tasks[0].title, 'Kaputte Referenz');
    // Reference stays unchanged because no mapping file existed.
    assert.match(state.tasks[0].note, /appimg:\/\/\//);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await db.close();
  }
});
