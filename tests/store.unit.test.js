'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// We test the purely rule-based helpers directly so refactorings of the
// store logic immediately. That's why we export the helpers explicitly.
const storeMod = require('../server/store');

// Small helper: build a minimal snapshot object for diff/coalescing tests.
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

test('normTags: trims, removes empties, dedupes case-insensitively and keeps first spelling', () => {
  // Safeguard for tag normalization because it is central for writes/filtering.
  const normTags = storeMod.normTags;
  assert.deepEqual(normTags(['  Job  ', 'job', 'JOB', '', 'Privat', ' privat ']), ['Job', 'Privat']);
  assert.deepEqual(normTags('a, b, A, ,c'), ['a', 'b', 'c']);
  assert.deepEqual(normTags(null), []);
});

test('clampHours: begrenzt auf 0..24 und rundet auf Viertelstunden', () => {
  // Work hours must not be negative/too large and are stored in 0.25 steps.
  const clampHours = storeMod.clampHours;
  assert.equal(clampHours(-1), 0);
  assert.equal(clampHours(0.1), 0);
  assert.equal(clampHours(0.2), 0.25);
  assert.equal(clampHours(1.3), 1.25);
  assert.equal(clampHours(99), 24);
  assert.equal(clampHours('foo'), 0);
});

test('clampPriority: neue Skala 1..5, Default 5, Legacy 6..10 wird semantisch gemappt', () => {
  // Priority is a core UI/sorting field; legacy mapping must remain stable.
  const clampPriority = storeMod.clampPriority;
  assert.equal(clampPriority(1), 1);
  assert.equal(clampPriority(5), 5);
  assert.equal(clampPriority(0), 5);
  assert.equal(clampPriority(undefined), 5);
  // Legacy: 6->3, 7->2, 8->2, 9->1, 10->1 (old "high" -> new "critical")
  assert.equal(clampPriority(6), 3);
  assert.equal(clampPriority(7), 2);
  assert.equal(clampPriority(8), 2);
  assert.equal(clampPriority(9), 1);
  assert.equal(clampPriority(10), 1);
});

test('diffSnapshots: detects field, tag, subtask and worklog changes', () => {
  // The diff drives history. It must report relevant changes but no false deltas.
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
  // Important for idempotency: no phantom revisions when nothing changed.
  const diffSnapshots = storeMod.diffSnapshots;
  const a = snap({ tags: ['x'], subtasks: [{ id: 's1', title: 'S', done: false, note: 'n' }] });
  const b = snap({ tags: ['x'], subtasks: [{ id: 's1', title: 'S', done: false, note: 'n' }] });
  assert.deepEqual(diffSnapshots(a, b), {});
});

test('isCoalescableChangeSet: text changes yes, structural/list-related no', () => {
  // Coalescing should merge typing but not swallow real status changes.
  const { isCoalescableChangeSet } = storeMod;
  assert.equal(isCoalescableChangeSet({ title: { old: 'a', new: 'b' } }), true);
  assert.equal(isCoalescableChangeSet({ note: { old: '', new: 'x' } }), true);
  assert.equal(isCoalescableChangeSet({ waitingFor: { old: '', new: 'Max' } }), true);
  // Structural subtask change (done toggled) must not be coalesced.
  assert.equal(isCoalescableChangeSet({
    subtasks: {
      old: [{ id: 's1', title: 'S', done: false, note: '' }],
      new: [{ id: 's1', title: 'S', done: true, note: '' }],
    },
  }), false);
  // Pure text change in subtask note/title with same structure/done flag is coalescable.
  assert.equal(isCoalescableChangeSet({
    subtasks: {
      old: [{ id: 's1', title: 'S', done: false, note: '' }],
      new: [{ id: 's1', title: 'S neu', done: false, note: 'x' }],
    },
  }), true);
  // List/field changes are not coalescable.
  assert.equal(isCoalescableChangeSet({ list: { old: 'inbox', new: 'working' } }), false);
  assert.equal(isCoalescableChangeSet({ priority: { old: 5, new: 1 } }), false);
  assert.equal(isCoalescableChangeSet({}), false);
});


test('createStore: composes repositories without silent method collisions', () => {
  // The facade must fail loudly if two repositories ever expose the same method.
  const store = storeMod.createStore({});
  assert.equal(typeof store.getUserById, 'function');
  assert.equal(typeof store.getTaskById, 'function');
  assert.equal(typeof store.getTaskHistory, 'function');
});

test('composeStoreParts: rejects duplicate method names', () => {
  assert.throws(
    () => storeMod.composeStoreParts([{ same() {} }, { same() {} }]),
    /Duplicate store method: same/
  );
});
