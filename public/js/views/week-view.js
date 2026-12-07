'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, i18n, fmtDate, fmtHours, fmtTime, todayStr, localDateStr, $ } from '../core/format.js';
import { weekDates, isoWeek } from '../core/dates.js';

export function createWeekView({ getData, setView, render, dayTasks, dayHours, getHours }) {
  return function renderWeek(main, anchorDateStr) {

  const dates = weekDates(anchorDateStr);
  const mon = dates[0];
  const sun = dates[6];
  const monD = new Date(mon + 'T12:00:00');
  const sunD = new Date(sun + 'T12:00:00');
  const prevAnchor = localDateStr(new Date(monD.getTime() - 864e5));
  const nextAnchor = localDateStr(new Date(sunD.getTime() + 864e5));
  const rangeLabel = `${fmtDate(mon)} – ${fmtDate(sun)}`;
  const kw = isoWeek(mon);

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  main.innerHTML = `
    <div class="day-head">
      <button class="day-nav" id="w-prev" title="${tr('Vorherige Woche')}">‹</button>
      <div>
        <h1>${iconSvg('calendar-days', 'icon-diary title-icon')}${tr('Wochenansicht · KW {week}', { week: kw })}</h1>
        <div class="subtitle">${rangeLabel}</div>
      </div>
      <button class="day-nav" id="w-next" title="${tr('Nächste Woche')}">›</button>
      <span style="flex:1"></span>
      <button class="ghost-btn" id="w-back-diary" type="button">${tr('Tagebuch')}</button>
    </div>
    <div class="week-grid" id="week-grid"></div>
  `;

  $('#w-prev').onclick = () => { setView({ type: 'week', date: prevAnchor }); render(); };
  $('#w-next').onclick = () => { setView({ type: 'week', date: nextAnchor }); render(); };
  $('#w-back-diary').onclick = () => { setView({ type: 'diary' }); render(); };

  const grid = $('#week-grid');
  for (let i = 0; i < dates.length; i++) {
    const dateStr = dates[i];
    const isWeekend = i >= 5;
    const { worked } = dayTasks(dateStr);
    const extras = ((getData().days[dateStr] || {}).extras) || [];
    const commentsFor = (t) => (t.comments || [])
      .filter((c) => c.createdAt.startsWith(dateStr))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const hasComments = worked.some((t) => commentsFor(t).length > 0);
    const hasActivity = worked.length > 0 || extras.length > 0 || hasComments;
    if (isWeekend && !hasActivity) continue;

    const d = new Date(dateStr + 'T12:00:00');
    const weekday = new Intl.DateTimeFormat(i18n.getLocale(), { weekday: 'long' }).format(d);
    const isToday = dateStr === todayStr();
    const totalHours = dayHours(dateStr);

    const dayEl = document.createElement('section');
    dayEl.className = 'week-day' + (isToday ? ' today' : '') + (!hasActivity ? ' empty' : '');

    let itemsHtml = '';
    if (!hasActivity) {
      itemsHtml = `<div class="week-empty">${tr('Keine Einträge')}</div>`;
    } else {
      for (const t of worked) {
        const hours = getHours(t, dateStr);
        const hoursTxt = hours > 0 ? `<span class="week-hours">${iconSvg('clock', 'icon-hours chip-icon')}${esc(fmtHours(hours))}</span>` : '';
        const cs = commentsFor(t);
        const commentsHtml = cs.length ? `
          <div class="week-comments">
            ${cs.map((c) => `
              <div class="week-comment">
                <span class="week-comment-text">${esc(c.text)}</span>
                <span class="week-comment-time">${esc(fmtTime(c.createdAt))}</span>
              </div>`).join('')}
          </div>` : '';
        itemsHtml += `
          <div class="week-item">
            <div class="week-item-head">
              <span class="week-item-title">${esc(t.title || tr('(ohne Titel)'))}</span>
              ${hoursTxt}
            </div>
            ${commentsHtml}
          </div>`;
      }
      for (const ex of extras) {
        const hoursTxt = ex.hours ? `<span class="week-hours">${iconSvg('clock', 'icon-hours chip-icon')}${esc(fmtHours(ex.hours))}</span>` : '';
        itemsHtml += `
          <div class="week-item week-item-extra">
            <div class="week-item-head">
              <span class="week-item-title">${iconSvg('globe', 'icon-overview chip-icon')}${esc(ex.title || tr('(ohne Titel)'))}</span>
              ${hoursTxt}
            </div>
          </div>`;
      }
    }

    dayEl.innerHTML = `
      <div class="week-day-head">
        <div class="week-day-name">${esc(weekday)}${isToday ? tr(' · Heute') : ''}</div>
        <div class="week-day-date">${esc(fmtDate(dateStr))}</div>
        <div class="week-day-meta">
          ${totalHours > 0 ? `<span class="d-chip hours">${iconSvg('clock', 'icon-hours chip-icon')}${esc(fmtHours(totalHours))}</span>` : ''}
          ${worked.length ? `<span class="d-chip worked">${iconSvg('wrench', 'icon-worked chip-icon')}${worked.length}</span>` : ''}
        </div>
      </div>
      <div class="week-day-body">${itemsHtml}</div>
    `;
    grid.appendChild(dayEl);
  }
}
}

