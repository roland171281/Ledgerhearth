'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// Wir testen die rein regelbasierten Helfer direkt, damit Refactorings an der
// Store-Logik sofort auffallen. Dafür exportieren wir die Helfer explizit.
const storeMod = require('../server/store');

// Kleine Hilfsfunktion: Snapshot-Minimalobjekt für Diff/Koaleszenz-Tests bauen.
function snap(overrides = {}) {
  return {
    id: 't1',
    title: 'A',
    list: 'inbox',
    done: false,
    completedAt: null,
    waitingFor: '',
    due: '',
    note: '',
    priority: 5,
    prevList: null,
    tags: [],
    subtasks: [],
    workDays: [],
    workHours: {},
    ...overrides,
  };
}

test('normTags: trimmt, entfernt Leere, dedupliziert case-insensitiv und behält erste Schreibweise', () => {
  // Absicherung der Tag-Normalisierung, weil sie beim Schreiben/Filtern zentral ist.
  const normTags = storeMod.normTags;
  assert.deepEqual(normTags(['  Job  ', 'job', 'JOB', '', 'Privat', ' privat ']), ['Job', 'Privat']);
  assert.deepEqual(normTags('a, b, A, ,c'), ['a', 'b', 'c']);
  assert.deepEqual(normTags(null), []);
});

test('clampHours: begrenzt auf 0..24 und rundet auf Viertelstunden', () => {
  // Arbeitszeiten dürfen nicht negativ/übergroß werden und werden in 0.25-Schritten gespeichert.
  const clampHours = storeMod.clampHours;
  assert.equal(clampHours(-1), 0);
  assert.equal(clampHours(0.1), 0);
  assert.equal(clampHours(0.2), 0.25);
  assert.equal(clampHours(1.3), 1.25);
  assert.equal(clampHours(99), 24);
  assert.equal(clampHours('foo'), 0);
});

test('clampPriority: neue Skala 1..5, Default 5, Legacy 6..10 wird semantisch gemappt', () => {
  // Priorität ist ein Kernfeld der UI/Sortierung; Legacy-Mapping muss stabil bleiben.
  const clampPriority = storeMod.clampPriority;
  assert.equal(clampPriority(1), 1);
  assert.equal(clampPriority(5), 5);
  assert.equal(clampPriority(0), 5);
  assert.equal(clampPriority(undefined), 5);
  // Legacy: 6→3, 7→2, 8→2, 9→1, 10→1 (alte "hoch" -> neue "kritisch")
  assert.equal(clampPriority(6), 3);
  assert.equal(clampPriority(7), 2);
  assert.equal(clampPriority(8), 2);
  assert.equal(clampPriority(9), 1);
  assert.equal(clampPriority(10), 1);
});

test('diffSnapshots: erkennt Feld-, Tag-, Subtask- und Worklog-Änderungen', () => {
  // Der Diff treibt die History. Er muss relevante Änderungen liefern, aber keine falschen Deltas.
  const diffSnapshots = storeMod.diffSnapshots;
  const a = snap({ title: 'Alt', tags: ['a'], subtasks: [{ id: 's1', title: 'S', done: false, note: '' }], workDays: ['2026-12-01'], workHours: { '2026-12-01': 1 } });
  const b = snap({ title: 'Neu', tags: ['a', 'b'], subtasks: [{ id: 's1', title: 'S', done: true, note: '' }], workDays: ['2026-12-01'], workHours: { '2026-12-01': 2 } });
  const d = diffSnapshots(a, b);
  assert.deepEqual(d.title, { old: 'Alt', new: 'Neu' });
  assert.deepEqual(d.tags, { old: ['a'], new: ['a', 'b'] });
  assert.equal(d.subtasks.old[0].done, false);
  assert.equal(d.subtasks.new[0].done, true);
  assert.deepEqual(d.work, { old: { workDays: ['2026-12-01'], workHours: { '2026-12-01': 1 } }, new: { workDays: ['2026-12-01'], workHours: { '2026-12-01': 2 } } });
});

test('diffSnapshots: identische Snapshots erzeugen leeres Changeset', () => {
  // Wichtig für Idempotenz: keine Schein-Revisionen, wenn nichts passiert ist.
  const diffSnapshots = storeMod.diffSnapshots;
  const a = snap({ tags: ['x'], subtasks: [{ id: 's1', title: 'S', done: false, note: 'n' }] });
  const b = snap({ tags: ['x'], subtasks: [{ id: 's1', title: 'S', done: false, note: 'n' }] });
  assert.deepEqual(diffSnapshots(a, b), {});
});

test('isCoalescableChangeSet: Text-Änderungen ja, strukturelle/listenbezogene nein', () => {
  // Koaleszenz soll Tippen zusammenfassen, aber echte Statuswechsel nicht verschlucken.
  const { isCoalescableChangeSet } = storeMod;
  assert.equal(isCoalescableChangeSet({ title: { old: 'a', new: 'b' } }), true);
  assert.equal(isCoalescableChangeSet({ note: { old: '', new: 'x' } }), true);
  assert.equal(isCoalescableChangeSet({ waitingFor: { old: '', new: 'Max' } }), true);
  // Strukturelle Subtask-Änderung (done toggled) darf nicht koalesziert werden.
  assert.equal(isCoalescableChangeSet({
    subtasks: {
      old: [{ id: 's1', title: 'S', done: false, note: '' }],
      new: [{ id: 's1', title: 'S', done: true, note: '' }],
    },
  }), false);
  // Reine Textänderung in Subtask-Notiz/Titel bei gleicher Struktur/Done-Flag ist koaleszierbar.
  assert.equal(isCoalescableChangeSet({
    subtasks: {
      old: [{ id: 's1', title: 'S', done: false, note: '' }],
      new: [{ id: 's1', title: 'S neu', done: false, note: 'x' }],
    },
  }), true);
  // Listen-/Feldwechsel sind nicht koaleszierbar.
  assert.equal(isCoalescableChangeSet({ list: { old: 'inbox', new: 'working' } }), false);
  assert.equal(isCoalescableChangeSet({ priority: { old: 5, new: 1 } }), false);
  assert.equal(isCoalescableChangeSet({}), false);
});
