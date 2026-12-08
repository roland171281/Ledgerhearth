'use strict';

/**
 * Derive the "today" task groups from the task snapshot.
 *
 * Today is a view, not a stored list:
 * - overdue: open tasks with a deadline before today
 * - dueToday: open tasks with a deadline today
 * - working: remaining open WORKING ON tasks
 * - worked: open tasks with work logged today that are not already above
 *
 * Each task appears in exactly one group. DONE and SOMEDAY never appear.
 */
function byPriority(a, b) {
  return (a.priority || 5) - (b.priority || 5) ||
    (a.due || '').localeCompare(b.due || '') ||
    (a.createdAt || '').localeCompare(b.createdAt || '');
}

export function selectToday(tasks, today) {
  const open = (tasks || []).filter((t) =>
    !t.done && t.list !== 'done' && t.list !== 'someday'
  );

  const overdue = [];
  const dueToday = [];
  const working = [];
  const worked = [];
  const seen = new Set();

  for (const t of open) {
    if (t.due && t.due < today) {
      overdue.push(t);
      seen.add(t.id);
    } else if (t.due === today) {
      dueToday.push(t);
      seen.add(t.id);
    } else if (t.list === 'working') {
      working.push(t);
      seen.add(t.id);
    }
  }

  for (const t of open) {
    if (seen.has(t.id)) continue;
    if ((t.workDays || []).includes(today)) worked.push(t);
  }

  overdue.sort(byPriority);
  dueToday.sort(byPriority);
  working.sort(byPriority);
  worked.sort(byPriority);

  return {
    overdue,
    dueToday,
    working,
    worked,
    total: overdue.length + dueToday.length + working.length + worked.length,
  };
}
