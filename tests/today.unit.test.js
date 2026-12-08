'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Load the browser ES module without a bundler. today.js is intentionally
// dependency-free, so a data URL import keeps this test fast and isolated.
const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core', 'today.js'), 'utf8');
const modPromise = import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const TODAY = '2026-12-07';

function task(overrides = {}) {
  return {
    id: 't' + Math.random().toString(36).slice(2),
    title: 'Task',
    list: 'inbox',
    done: false,
    due: '',
    priority: 5,
    createdAt: '2026-12-01T10:00:00.000Z',
    workDays: [],
    ...overrides,
  };
}

test('selectToday: groups open tasks once and excludes done/someday', async () => {
  const { selectToday } = await modPromise;
  const overdue = task({ id: 'overdue', due: '2026-12-05', priority: 3 });
  const dueToday = task({ id: 'today', due: TODAY, priority: 2 });
  const working = task({ id: 'working', list: 'working', priority: 4 });
  const worked = task({ id: 'worked', list: 'backlog', workDays: [TODAY], priority: 3 });
  const workingDueToday = task({ id: 'working-today', list: 'working', due: TODAY });
  const workingOverdue = task({ id: 'working-overdue', list: 'working', due: '2026-12-06' });
  const done = task({ id: 'done', list: 'done', done: true, due: TODAY, workDays: [TODAY] });
  const someday = task({ id: 'someday', list: 'someday', due: TODAY });
  const unrelated = task({ id: 'unrelated', due: '2026-12-20' });

  const result = selectToday([
    overdue, dueToday, working, worked, workingDueToday, workingOverdue, done, someday, unrelated,
  ], TODAY);

  assert.deepEqual(result.overdue.map((t) => t.id).sort(), ['overdue', 'working-overdue']);
  assert.deepEqual(result.dueToday.map((t) => t.id).sort(), ['today', 'working-today']);
  assert.deepEqual(result.working.map((t) => t.id), ['working']);
  assert.deepEqual(result.worked.map((t) => t.id), ['worked']);
  assert.equal(result.total, 6);
});

test('selectToday: a task is never duplicated across groups', async () => {
  const { selectToday } = await modPromise;
  const t = task({ id: 'both', list: 'working', due: TODAY, workDays: [TODAY] });
  const result = selectToday([t], TODAY);
  const all = [...result.overdue, ...result.dueToday, ...result.working, ...result.worked];
  assert.equal(all.filter((x) => x.id === 'both').length, 1);
  assert.deepEqual(result.dueToday.map((x) => x.id), ['both']);
});

test('selectToday: sorts each group by priority and keeps empty groups', async () => {
  const { selectToday } = await modPromise;
  const p4 = task({ id: 'p4', list: 'working', priority: 4 });
  const p1 = task({ id: 'p1', list: 'working', priority: 1 });
  const result = selectToday([p4, p1], TODAY);
  assert.deepEqual(result.working.map((t) => t.id), ['p1', 'p4']);
  assert.deepEqual(result.overdue, []);
  assert.deepEqual(result.dueToday, []);
  assert.deepEqual(result.worked, []);
  assert.equal(result.total, 2);
});
