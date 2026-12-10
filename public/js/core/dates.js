'use strict';

import { localDateStr } from './format.js';

function weekStart(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  const day = (d.getDay() + 6) % 7; // Mo=0 ... So=6
  d.setDate(d.getDate() - day);
  return localDateStr(d);
}

function weekDates(anchor) {
  const mon = new Date(weekStart(anchor) + 'T12:00:00');
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(mon);
    d.setDate(mon.getDate() + i);
    return localDateStr(d);
  });
}

function isoWeek(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  const day = (d.getDay() + 6) % 7; // Mo=0 ... So=6
  d.setDate(d.getDate() - day + 3); // Donnerstag dieser Woche
  const firstThu = new Date(d.getFullYear(), 0, 4);
  const firstDay = (firstThu.getDay() + 6) % 7;
  firstThu.setDate(firstThu.getDate() - firstDay + 3);
  return 1 + Math.round((d - firstThu) / 604800000);
}

export { weekStart, weekDates, isoWeek };
