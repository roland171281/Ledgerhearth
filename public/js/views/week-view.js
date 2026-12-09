'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, i18n, fmtDate, fmtHours, fmtTime, todayStr, localDateStr, $ } from '../core/format.js';
import { weekDates, isoWeek } from '../core/dates.js';

export function createWeekView({ getData, setView, render, dayTasks, dayHours, getHours }) {
  let showWeekComments = false;
  const collapsedWeekDays = new Set();

  return function renderWeek(main, anchorDateStr, mode = 'week') {
    const isMonth = mode === 'month';
    const anchorD = new Date(anchorDateStr + 'T12:00:00');
    const monthFirst = new Date(anchorD.getFullYear(), anchorD.getMonth(), 1, 12);
    const monthLast = new Date(anchorD.getFullYear(), anchorD.getMonth() + 1, 0, 12);
    const dates = isMonth
      ? Array.from({ length: monthLast.getDate() }, (_, i) => localDateStr(new Date(anchorD.getFullYear(), anchorD.getMonth(), i + 1, 12)))
      : weekDates(anchorDateStr);
    const mon = dates[0];
    const sun = dates[dates.length - 1];
    const monD = new Date(mon + 'T12:00:00');
    const sunD = new Date(sun + 'T12:00:00');
    const prevAnchor = localDateStr(new Date((isMonth ? monthFirst : monD).getTime() - 864e5));
    const nextAnchor = localDateStr(new Date((isMonth ? monthLast : sunD).getTime() + 864e5));
    const monthLabel = new Intl.DateTimeFormat(i18n.getLocale(), { month: 'long', year: 'numeric' }).format(anchorD);
    const rangeLabel = isMonth
      ? `${fmtDate(localDateStr(monthFirst))} – ${fmtDate(localDateStr(monthLast))}`
      : `${fmtDate(mon)} – ${fmtDate(sun)}`;
    const kw = isoWeek(mon);

    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const commentsFor = (t, dateStr) => (t.comments || [])
      .filter((c) => c.createdAt.startsWith(dateStr))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const days = dates.map((dateStr, index) => {
      const { done, worked } = dayTasks(dateStr);
      const byId = new Map();
      for (const task of worked) byId.set(task.id, task);
      for (const task of done) byId.set(task.id, task);
      const tasks = [...byId.values()].sort((a, b) =>
        (a.createdAt || '').localeCompare(b.createdAt || '') ||
        String(a.title || '').localeCompare(String(b.title || ''))
      );
      const extras = ((getData().days[dateStr] || {}).extras) || [];
      const commentCount = tasks.reduce((n, t) => n + commentsFor(t, dateStr).length, 0);
      const totalHours = dayHours(dateStr);
      const isToday = dateStr === todayStr();
      const hasActivity = tasks.length > 0 || extras.length > 0 || commentCount > 0;
      const status = isToday ? 'today'
        : tasks.some((t) => t.done) ? 'done'
          : (extras.length && !tasks.length) ? 'extra'
            : tasks.length ? 'work' : 'notes';
      const d = new Date(dateStr + 'T12:00:00');
      const weekday = new Intl.DateTimeFormat(i18n.getLocale(), { weekday: 'long' }).format(d);
      return { dateStr, index, isToday, hasActivity, status, tasks, extras, commentCount, totalHours, weekday, commentsFor };
    }).filter((day) => day.hasActivity);

    const weekCommentTasks = days.reduce((n, day) => n + day.tasks.filter((t) => day.commentsFor(t, day.dateStr).length > 0).length, 0);

    main.innerHTML = `
      <div class="day-head week-head">
        <button class="day-nav" id="w-prev" title="${isMonth ? tr('Vorheriger Monat') : tr('Vorherige Woche')}">‹</button>
        <div>
          <h1>${iconSvg('calendar-days', 'icon-diary title-icon')}${isMonth ? tr('Monatsansicht · {month}', { month: monthLabel }) : tr('Wochenansicht · KW {week}', { week: kw })}</h1>
          <div class="subtitle">${rangeLabel}</div>
        </div>
        <button class="day-nav" id="w-next" title="${isMonth ? tr('Nächster Monat') : tr('Nächste Woche')}">›</button>
        <span class="week-head-spacer"></span>
        <div class="view-toggle" id="week-mode-toggle" title="${tr('Ansicht umschalten')}">
          <button type="button" data-mode="week" class="${isMonth ? '' : 'on'}">${tr('Woche')}</button>
          <button type="button" data-mode="month" class="${isMonth ? 'on' : ''}">${tr('Monat')}</button>
        </div>
        <button class="ghost-btn week-comments-toggle${showWeekComments ? ' active' : ''}" id="week-comments-toggle" type="button" aria-pressed="${showWeekComments}" title="${tr('Alle Kommentare ein-/ausblenden')}">${iconSvg('message-square', 'icon-comments button-icon')} ${tr('Kommentare')}<span class="comments-toggle-count">${weekCommentTasks}</span></button>
      </div>
      <div class="week-grid" id="week-grid"></div>
    `;

    $('#w-prev').onclick = () => { setView({ type: 'week', date: prevAnchor, mode }); render(); };
    $('#w-next').onclick = () => { setView({ type: 'week', date: nextAnchor, mode }); render(); };
    for (const button of main.querySelectorAll('#week-mode-toggle button')) {
      button.onclick = () => {
        if (button.dataset.mode === mode) return;
        setView({ type: 'week', date: anchorDateStr, mode: button.dataset.mode });
        render();
      };
    }
    $('#week-comments-toggle').onclick = () => { showWeekComments = !showWeekComments; render(); };

    const grid = $('#week-grid');
    if (!days.length) {
      grid.innerHTML = `<div class="week-empty week-empty-page">${isMonth ? tr('Keine Einträge in diesem Monat.') : tr('Keine Einträge in dieser Woche.')}</div>`;
      return;
    }

    for (const day of days) {
      const dayEl = document.createElement('section');
      const collapsed = collapsedWeekDays.has(day.dateStr);
      dayEl.className = `week-day status-${day.status}${day.isToday ? ' today' : ''}${collapsed ? ' collapsed' : ''}`;
      dayEl.dataset.date = day.dateStr;

      let itemsHtml = '';
      for (const t of day.tasks) {
        const hours = getHours(t, day.dateStr);
        const hoursHtml = hours > 0
          ? `<span class="week-hours">${iconSvg('clock', 'icon-hours chip-icon')}${esc(fmtHours(hours))}</span>`
          : `<span class="week-hours empty">—</span>`;
        const cs = day.commentsFor(t, day.dateStr);
        const commentsHtml = showWeekComments && cs.length ? `
          <div class="week-comments">
            ${cs.map((c) => `
              <div class="week-comment">
                ${iconSvg('message-square', 'icon-comments chip-icon')}
                <span class="week-comment-text">${esc(c.text)}</span>
                <span class="week-comment-time">${esc(fmtTime(c.createdAt))}</span>
              </div>`).join('')}
          </div>` : '';
        itemsHtml += `
          <div class="week-item${t.done ? ' done' : ''}">
            <div class="week-item-head">
              <span class="week-item-title">${esc(t.title || tr('(ohne Titel)'))}</span>
              ${hoursHtml}
            </div>
            ${commentsHtml}
          </div>`;
      }
      for (const ex of day.extras) {
        const hoursHtml = ex.hours
          ? `<span class="week-hours">${iconSvg('clock', 'icon-hours chip-icon')}${esc(fmtHours(ex.hours))}</span>`
          : `<span class="week-hours empty">—</span>`;
        itemsHtml += `
          <div class="week-item week-item-extra">
            <div class="week-item-head">
              <span class="week-item-title">${iconSvg('globe', 'icon-overview chip-icon')}${esc(ex.title || tr('(ohne Titel)'))}</span>
              ${hoursHtml}
            </div>
          </div>`;
      }

      const count = day.tasks.length + day.extras.length;
      dayEl.innerHTML = `
        <div class="week-day-head" role="button" tabindex="0" aria-expanded="${!collapsed}" aria-controls="week-day-${day.index}">
          <span class="week-chevron">${iconSvg('chevron-right', 'week-chevron')}</span>
          <span class="week-day-name">${esc(day.weekday)}${day.isToday ? `<span class="week-today">${tr('Heute')}</span>` : ''}</span>
          <span class="week-day-date">${esc(fmtDate(day.dateStr))}</span>
          <span class="week-day-spacer"></span>
          ${day.totalHours > 0 ? `<span class="day-hours">${iconSvg('clock', 'icon-hours chip-icon')}${esc(fmtHours(day.totalHours))}</span>` : ''}
          <span class="day-count">${tr(count === 1 ? '{count} Eintrag' : '{count} Einträge', { count })}</span>
          ${day.commentCount ? `<span class="day-comments">${iconSvg('message-square', 'icon-comments chip-icon')}${day.commentCount}</span>` : ''}
        </div>
        <div class="week-day-body" id="week-day-${day.index}">${itemsHtml}</div>
      `;

      const head = dayEl.querySelector('.week-day-head');
      head.onclick = () => {
        const isCollapsed = dayEl.classList.toggle('collapsed');
        head.setAttribute('aria-expanded', String(!isCollapsed));
        if (isCollapsed) collapsedWeekDays.add(day.dateStr);
        else collapsedWeekDays.delete(day.dateStr);
      };
      head.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          head.click();
        }
      };
      grid.appendChild(dayEl);
    }
  };
}
