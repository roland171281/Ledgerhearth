'use strict';

/**
 * Due dates are calendar dates, not timestamps or reminders.
 *
 * All comparisons use date-only UTC day numbers so that daylight-saving
 * changes and the local timezone cannot shift a deadline by one day.
 */

function parseDateParts(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day, utc };
}

/** Local noon for a date-only ISO string (safe for weekday formatting). */
export function parseDueDate(iso) {
  const p = parseDateParts(iso);
  return p ? new Date(p.year, p.month - 1, p.day, 12) : null;
}

/** Classify a due date relative to a date-only "today" value. */
export function classifyDue(iso, today) {
  const due = parseDateParts(iso);
  const base = parseDateParts(today);
  if (!due || !base) return 'none';
  const days = Math.round((due.utc - base.utc) / 86400000);
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days <= 7) return 'soon';
  return 'later';
}

function stateLabel(state, options) {
  if (state === 'overdue') return options.overdueLabel || 'Overdue';
  if (state === 'today') return options.todayLabel || 'Today';
  if (state === 'tomorrow') return options.tomorrowLabel || 'Tomorrow';
  return options.dueLabel || 'Due';
}

/**
 * Short label for a task row. The caller supplies localized labels and date
 * formatters so this module stays dependency-free and easy to unit-test.
 */
export function formatDueLabel(iso, today, options = {}) {
  const state = classifyDue(iso, today);
  if (state === 'none') return '';
  const dateShort = options.dateShort || ((value) => value);
  const weekdayShort = options.weekdayShort || (() => '');
  if (state === 'overdue') return `${stateLabel(state, options)} · ${dateShort(iso)}`;
  if (state === 'today') return stateLabel(state, options);
  if (state === 'tomorrow') return stateLabel(state, options);
  if (state === 'soon') return `${weekdayShort(iso)} ${dateShort(iso)}`.trim();
  return dateShort(iso);
}

/** Label plus a full-date tooltip/aria-label. */
export function dueDateInfo(iso, today, options = {}) {
  const state = classifyDue(iso, today);
  if (state === 'none') return { state, label: '', title: '' };
  const dateLong = options.dateLong || ((value) => value);
  return {
    state,
    label: formatDueLabel(iso, today, options),
    title: `${stateLabel(state, options)} · ${dateLong(iso)}`,
  };
}
