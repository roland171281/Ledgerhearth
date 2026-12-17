'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, i18n, fmtDate, fmtDateShort, todayStr } from '../core/format.js';
import { dueDateInfo, parseDueDate } from '../core/due-date.js';

/**
 * Shared due-date badge for list rows, overview cards and the HEUTE cockpit.
 * `compact` shows only the date (the surrounding group already gives the
 * relative context); the accessible title always keeps the full hint.
 */
export function dueBadge(t, { compact = false } = {}) {
  if (!t || t.done || !t.due) return { html: '', state: 'none', label: '', title: '' };
  const info = dueDateInfo(t.due, todayStr(), {
    dateShort: fmtDateShort,
    dateLong: fmtDate,
    weekdayShort: (iso) => i18n.formatWeekdayShort(parseDueDate(iso)),
    overdueLabel: tr('Überfällig'),
    todayLabel: tr('Heute'),
    tomorrowLabel: tr('Morgen'),
    dueLabel: tr('Fällig'),
  });
  if (info.state === 'none') return { html: '', state: 'none', label: '', title: '' };
  const icon = info.state === 'overdue' ? 'alert-triangle' : 'calendar-days';
  const label = compact ? fmtDateShort(t.due) : info.label;
  return {
    state: info.state,
    label,
    title: info.title,
    html: `<span class="due-slot due-${info.state}" title="${info.title}" aria-label="${info.title}">${iconSvg(icon, 'icon-due')}<span class="due-label">${label}</span></span>`,
  };
}
