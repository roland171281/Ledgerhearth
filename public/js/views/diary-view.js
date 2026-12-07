'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, i18n, fmtDate, fmtHours, todayStr, $ } from '../core/format.js';

export function createDiaryView({ getData, setView, render, dayTasks, dayHours }) {
  return function renderDiary(main) {

  main.innerHTML = `
    <h1>${iconSvg('calendar-days', 'icon-diary title-icon')}DIARY</h1>
    <div class="subtitle">${tr('Was habe ich wann gemacht – pro Tag gespeichert')}</div>
    <div class="day-grid" id="day-grid"></div>
  `;
  const grid = $('#day-grid');
  const today = todayStr();
  const days = new Set([today]);
  for (const t of getData().tasks) {
    if (t.completedAt) days.add(t.completedAt.slice(0, 10));
    days.add(t.createdAt.slice(0, 10));
  }
  for (const d of Object.keys(getData().days)) days.add(d);
  const sorted = [...days].sort().reverse().slice(0, 60);

  for (const d of sorted) {
    const { done, worked } = dayTasks(d);
    if (d !== today && !done.length && !worked.length && !(getData().days[d]?.notes || '').trim()) continue;
    const row = document.createElement('div');
    row.className = 'day-row' + (d === today ? ' today' : '');
    const label = d === today ? tr('Heute · {date}', { date: fmtDate(d) }) : fmtDate(d);
    const wochentag = new Intl.DateTimeFormat(i18n.getLocale(), { weekday: 'long' }).format(new Date(d + 'T12:00:00'));
    row.innerHTML = `
      <span class="d-name">${label}</span>
      <span class="d-info">${wochentag}</span>
      ${done.length ? `<span class="d-chip">${iconSvg('circle-check', 'icon-done chip-icon')}${done.length} ${tr('erledigt')}</span>` : ''}
      ${worked.length ? `<span class="d-chip worked">${iconSvg('wrench', 'icon-worked chip-icon')}${worked.length}</span>` : ''}
      ${dayHours(d) > 0 ? `<span class="d-chip hours">${iconSvg('clock', 'icon-hours chip-icon')}${fmtHours(dayHours(d))}</span>` : ''}
      ${(getData().days[d]?.notes || '').trim() ? `<span class="d-chip note">${iconSvg('file-text', 'icon-notes chip-icon')}${tr('Notiz')}</span>` : ''}
    `;
    row.onclick = () => { setView({ type: 'day', date: d }); render(); };
    grid.appendChild(row);
  }
}
}

