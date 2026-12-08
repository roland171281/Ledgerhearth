'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Load the dependency-free browser module without a bundler.
const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core', 'due-date.js'), 'utf8');
const modPromise = import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const TODAY = '2026-12-07';
const LABELS = {
  dateShort: (iso) => `S(${iso})`,
  dateLong: (iso) => `L(${iso})`,
  weekdayShort: (iso) => `W(${iso})`,
  overdueLabel: 'Overdue',
  todayLabel: 'Today',
  tomorrowLabel: 'Tomorrow',
  dueLabel: 'Due',
};

test('classifyDue: overdue, today, tomorrow, next 7 days, later', async () => {
  const { classifyDue } = await modPromise;
  assert.equal(classifyDue('2026-12-06', TODAY), 'overdue');
  assert.equal(classifyDue(TODAY, TODAY), 'today');
  assert.equal(classifyDue('2026-12-08', TODAY), 'tomorrow');
  assert.equal(classifyDue('2026-12-09', TODAY), 'soon');
  assert.equal(classifyDue('2026-12-14', TODAY), 'soon'); // 7 days
  assert.equal(classifyDue('2026-12-15', TODAY), 'later'); // 8 days
  assert.equal(classifyDue('', TODAY), 'none');
  assert.equal(classifyDue('not-a-date', TODAY), 'none');
});

test('classifyDue: month, year and leap-day boundaries', async () => {
  const { classifyDue } = await modPromise;
  assert.equal(classifyDue('2026-02-01', '2026-01-31'), 'tomorrow');
  assert.equal(classifyDue('2026-02-07', '2026-01-31'), 'soon');
  assert.equal(classifyDue('2026-02-08', '2026-01-31'), 'later');
  assert.equal(classifyDue('2026-01-01', '2025-12-31'), 'tomorrow');
  assert.equal(classifyDue('2025-12-31', '2026-01-01'), 'overdue');
  assert.equal(classifyDue('2028-02-29', '2028-02-28'), 'tomorrow');
  assert.equal(classifyDue('2028-03-01', '2028-02-29'), 'tomorrow');
});

test('classifyDue: daylight-saving boundaries stay date-only', async () => {
  const { classifyDue } = await modPromise;
  // Europe/Berlin DST starts 2026-03-29 and ends 2026-10-25.
  assert.equal(classifyDue('2026-03-29', '2026-03-28'), 'tomorrow');
  assert.equal(classifyDue('2026-03-30', '2026-03-29'), 'tomorrow');
  assert.equal(classifyDue('2026-10-25', '2026-10-24'), 'tomorrow');
  assert.equal(classifyDue('2026-10-26', '2026-10-25'), 'tomorrow');
  assert.equal(classifyDue('2026-03-28', '2026-03-29'), 'overdue');
});

test('formatDueLabel: relative labels and localized date slots', async () => {
  const { formatDueLabel } = await modPromise;
  assert.equal(formatDueLabel('2026-12-06', TODAY, LABELS), 'Overdue · S(2026-12-06)');
  assert.equal(formatDueLabel(TODAY, TODAY, LABELS), 'Today');
  assert.equal(formatDueLabel('2026-12-08', TODAY, LABELS), 'Tomorrow');
  assert.equal(formatDueLabel('2026-12-10', TODAY, LABELS), 'W(2026-12-10) S(2026-12-10)');
  assert.equal(formatDueLabel('2026-12-18', TODAY, LABELS), 'S(2026-12-18)');
  assert.equal(formatDueLabel('', TODAY, LABELS), '');
});

test('dueDateInfo: label plus full-date accessible title', async () => {
  const { dueDateInfo } = await modPromise;
  assert.deepEqual(dueDateInfo('2026-12-06', TODAY, LABELS), {
    state: 'overdue',
    label: 'Overdue · S(2026-12-06)',
    title: 'Overdue · L(2026-12-06)',
  });
  assert.deepEqual(dueDateInfo(TODAY, TODAY, LABELS), {
    state: 'today',
    label: 'Today',
    title: 'Today · L(2026-12-07)',
  });
  assert.deepEqual(dueDateInfo('2026-12-18', TODAY, LABELS), {
    state: 'later',
    label: 'S(2026-12-18)',
    title: 'Due · L(2026-12-18)',
  });
  assert.deepEqual(dueDateInfo('', TODAY, LABELS), { state: 'none', label: '', title: '' });
});

test('parseDueDate: returns local noon, not a UTC-shifted timestamp', async () => {
  const { parseDueDate } = await modPromise;
  const d = parseDueDate('2026-03-29');
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 2);
  assert.equal(d.getDate(), 29);
  assert.equal(d.getHours(), 12);
  assert.equal(parseDueDate('nope'), null);
});
