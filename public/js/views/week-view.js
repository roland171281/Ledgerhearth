'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, i18n, fmtDate, fmtHours, fmtTime, todayStr, localDateStr, $ } from '../core/format.js';
import { weekDates, isoWeek } from '../core/dates.js';
import { calendarModeToggleHtml, bindCalendarModeToggle } from '../components/calendar-mode.js';

export function createWeekView({ getData, setView, render, dayTasks, dayHours, getHours, projectBadge }) {
  let showWeekComments = false;
  const expandedWeekComments = new Set(); // per-task inline comments: `${dateStr}:${taskId}`
  let monthResizeHandler = null;
  let monthResizeObserver = null;
  const collapsedWeekDays = new Set();

  return function renderWeek(main, anchorDateStr, mode = 'week') {
    const isMonth = mode === 'month';
    if (!isMonth && monthResizeHandler) {
      window.removeEventListener('resize', monthResizeHandler);
      monthResizeHandler = null;
    }
    if (!isMonth && monthResizeObserver) {
      monthResizeObserver.disconnect();
      monthResizeObserver = null;
    }
    const anchorD = new Date(anchorDateStr + 'T12:00:00');
    const monthFirst = new Date(anchorD.getFullYear(), anchorD.getMonth(), 1, 12);
    const monthLast = new Date(anchorD.getFullYear(), anchorD.getMonth() + 1, 0, 12);
    const dates = isMonth
      ? Array.from({ length: monthLast.getDate() }, (_, i) => localDateStr(new Date(anchorD.getFullYear(), anchorD.getMonth(), i + 1, 12)))
      : weekDates(anchorDateStr);
    const mon = dates[0];
    const sun = dates[dates.length - 1];
    const monD = new Date(mon + 'T12:00:00');
    // Navigate by whole periods so switching back to "Tag" keeps a sensible
    // anchor: the entered day, otherwise the first day of the visible period.
    const prevAnchor = isMonth
      ? localDateStr(new Date(anchorD.getFullYear(), anchorD.getMonth() - 1, 1, 12))
      : localDateStr(new Date(monD.getTime() - 7 * 864e5));
    const nextAnchor = isMonth
      ? localDateStr(new Date(anchorD.getFullYear(), anchorD.getMonth() + 1, 1, 12))
      : localDateStr(new Date(monD.getTime() + 7 * 864e5));
    const monthLabel = new Intl.DateTimeFormat(i18n.getLocale(), { month: 'long', year: 'numeric' }).format(anchorD);
    const rangeLabel = isMonth
      ? `${fmtDate(localDateStr(monthFirst))} – ${fmtDate(localDateStr(monthLast))}`
      : `${fmtDate(mon)} – ${fmtDate(sun)}`;
    const kw = isoWeek(mon);

    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const commentsFor = (t, dateStr) => (t.comments || [])
      .filter((c) => c.createdAt.startsWith(dateStr))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const allDays = dates.map((dateStr, index) => {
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
        : !hasActivity ? 'empty'
          : tasks.some((t) => t.done) ? 'done'
            : (extras.length && !tasks.length) ? 'extra'
              : tasks.length ? 'work' : 'notes';
      const d = new Date(dateStr + 'T12:00:00');
      const weekday = new Intl.DateTimeFormat(i18n.getLocale(), { weekday: 'long' }).format(d);
      return { dateStr, index, isToday, hasActivity, status, tasks, extras, commentCount, totalHours, weekday, commentsFor };
    });
    const days = allDays.filter((day) => day.hasActivity);
    const modeName = isMonth ? 'month' : 'week';
    const dayTarget = dates.includes(anchorDateStr) ? anchorDateStr : dates[0];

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
        ${calendarModeToggleHtml(modeName)}
        <button class="ghost-btn week-comments-toggle${!isMonth && showWeekComments ? ' active' : ''}" id="week-comments-toggle" type="button" aria-pressed="${!isMonth && showWeekComments}" ${isMonth ? 'disabled' : ''} title="${isMonth ? tr('Kommentare sind in der Monatsansicht nicht verfügbar') : tr('Alle Kommentare ein-/ausblenden')}">${iconSvg('message-square', 'icon-comments button-icon')} ${tr('Kommentare')}${isMonth ? '' : `<span class="comments-toggle-count">${weekCommentTasks}</span>`}</button>
      </div>
      <div class="week-grid" id="week-grid"></div>
    `;

    $('#w-prev').onclick = () => { setView({ type: 'week', date: prevAnchor, mode }); render(); };
    $('#w-next').onclick = () => { setView({ type: 'week', date: nextAnchor, mode }); render(); };
    bindCalendarModeToggle(main, { mode: modeName, date: dayTarget, setView, render });
    if (!isMonth) {
      $('#week-comments-toggle').onclick = () => { showWeekComments = !showWeekComments; render(); };
    }

    const grid = $('#week-grid');

    function renderMonthGrid(gridEl, allMonthDays) {
      if (monthResizeObserver) {
        monthResizeObserver.disconnect();
        monthResizeObserver = null;
      }
      const byDate = new Map(allMonthDays.map((day) => [day.dateStr, day]));
      const weekdayFmt = new Intl.DateTimeFormat(i18n.getLocale(), { weekday: 'short' });
      const shortWd = (dateStr) => weekdayFmt.format(new Date(dateStr + 'T12:00:00')).replace('.', '').toUpperCase();
      const cellHtml = (day) => {
        if (!day) return '<div class="month-cell outside"></div>';
        const dayNum = Number(day.dateStr.slice(-2));
        const items = [];
        for (const task of day.tasks) {
          const h = getHours(task, day.dateStr);
          items.push(`<div class="month-item${task.done ? ' done' : ''}"><span class="month-item-title">${esc(task.title || tr('(ohne Titel)'))}</span><span class="month-item-hours${h > 0 ? '' : ' empty'}">${h > 0 ? esc(fmtHours(h)) : '—'}</span></div>`);
        }
        for (const extra of day.extras) {
          items.push(`<div class="month-item extra"><span class="month-item-title">${iconSvg('globe', 'icon-overview chip-icon')}${esc(extra.title || tr('(ohne Titel)'))}</span><span class="month-item-hours${extra.hours ? '' : ' empty'}">${extra.hours ? esc(fmtHours(extra.hours)) : '—'}</span></div>`);
        }
        return `<section class="month-cell status-${day.status}${day.isToday ? ' today' : ''}" data-date="${day.dateStr}" tabindex="0" role="button" aria-label="${esc(fmtDate(day.dateStr))}">
          <header class="month-day-head"><span class="month-wd">${shortWd(day.dateStr)}</span><strong class="month-date">${dayNum}</strong>${day.isToday ? `<span class="month-today">${tr('Heute')}</span>` : ''}<span class="month-total">${day.totalHours > 0 ? `${iconSvg('clock', 'icon-hours chip-icon')}${esc(fmtHours(day.totalHours))}` : ''}</span></header>
          <div class="month-day-body">${items.join('')}<div class="month-more" hidden></div></div>
        </section>`;
      };

      const firstMonday = new Date(monthFirst.getTime());
      firstMonday.setDate(firstMonday.getDate() - ((firstMonday.getDay() + 6) % 7));
      // Weekend columns are month-wide per weekday: the Saturday column is
      // shown only if a Saturday in the month has activity, the Sunday
      // column only if a Sunday has activity. Exception: an active Sunday
      // keeps the Saturday column as a placeholder so Sunday stays in its
      // calendar position (7th column, all seven days shown). With neither
      // active, the calendar has only the five weekday columns.
      const hasWeekendActivityOn = (weekday) => allMonthDays.some((day) =>
        new Date(day.dateStr + 'T12:00:00').getDay() === weekday && day.hasActivity);
      const showSatColumn = hasWeekendActivityOn(6) || hasWeekendActivityOn(0);
      const showSunColumn = hasWeekendActivityOn(0);
      const weeks = [];
      for (const cur = new Date(firstMonday.getTime()); cur <= monthLast; cur.setDate(cur.getDate() + 7)) {
        const weekdays = [];
        for (let i = 0; i < 5; i++) {
          const d = new Date(cur.getTime());
          d.setDate(d.getDate() + i);
          const ds = localDateStr(d);
          weekdays.push(d >= monthFirst && d <= monthLast ? byDate.get(ds) : null);
        }
        const weekends = [];
        for (let i = 5; i < 7; i++) {
          const d = new Date(cur.getTime());
          d.setDate(d.getDate() + i);
          weekends.push(d >= monthFirst && d <= monthLast ? byDate.get(localDateStr(d)) : null);
        }
        weeks.push({ weekdays, weekends });
      }

      // Sat/Sun sit right of Friday in the same week row. The column count
      // is uniform for the whole month so Friday never shifts between weeks;
      // a lone active Saturday therefore keeps normal cell width instead of
      // stretching across the full width.
      const monthCols = 5 + (showSatColumn ? 1 : 0) + (showSunColumn ? 1 : 0);
      gridEl.classList.add('month-calendar');
      for (const week of weeks) {
        const row = document.createElement('div');
        row.className = 'month-week-row';
        row.style.gridTemplateColumns = `repeat(${monthCols}, minmax(0, 1fr))`;
        row.innerHTML = week.weekdays.map(cellHtml).join('')
          + (showSatColumn ? cellHtml(week.weekends[0]) : '')
          + (showSunColumn ? cellHtml(week.weekends[1]) : '');
        gridEl.appendChild(row);
      }

      const fitCell = (cell) => {
        const body = cell.querySelector('.month-day-body');
        if (!body || body.clientHeight <= 0) return;
        const items = [...body.querySelectorAll('.month-item')];
        const more = body.querySelector('.month-more');
        // Use both the hidden property and inline display so a stale cached
        // stylesheet without [hidden] cannot leave invisible rows in the flow.
        for (const item of items) {
          item.hidden = false;
          item.style.display = '';
        }
        if (more) {
          more.hidden = true;
          more.style.display = 'none';
        }
        if (!items.length) return;

        const itemHeight = items[0].getBoundingClientRect().height + 4; // 2px margin top/bottom
        if (!itemHeight) return;
        if (body.scrollHeight <= body.clientHeight) return;

        if (more) {
          more.hidden = false;
          more.style.display = '';
        }
        const moreHeight = more ? more.getBoundingClientRect().height + 4 : 0;
        if (more) {
          more.hidden = true;
          more.style.display = 'none';
        }
        let maxVisible = Math.max(1, Math.min(items.length, Math.floor((body.clientHeight - moreHeight) / itemHeight)));
        const apply = (count) => {
          for ( let i = 0; i < items.length; i++) {
            const hidden = i >= count;
            items[i].hidden = hidden;
            items[i].style.display = hidden ? 'none' : '';
          }
          if (count < items.length && more) {
            more.hidden = false;
            more.style.display = '';
            more.textContent = tr('+{count} weitere', { count: items.length - count });
          } else if (more) {
            more.hidden = true;
            more.style.display = 'none';
          }
        };
        apply(maxVisible);
      };

      for (const cell of gridEl.querySelectorAll('.month-cell[data-date]')) {
        const openDay = () => { setView({ type: 'day', date: cell.dataset.date }); render(); };
        cell.onclick = openDay;
        cell.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDay(); }
        };
      }
      const fitAll = () => {
        for (const cell of gridEl.querySelectorAll('.month-cell[data-date]')) fitCell(cell);
      };
      // Run after the grid has its final flex height. The first frame can still
      // report the previous/zero height on some layouts, which used to leave
      // cells with only one visible task.
      requestAnimationFrame(() => requestAnimationFrame(fitAll));
      setTimeout(fitAll, 120);
      setTimeout(fitAll, 350);
      if (monthResizeHandler) window.removeEventListener('resize', monthResizeHandler);
      monthResizeHandler = fitAll;
      window.addEventListener('resize', monthResizeHandler, { passive: true });
      monthResizeObserver = new ResizeObserver(fitAll);
      monthResizeObserver.observe(gridEl);
      for (const body of gridEl.querySelectorAll('.month-day-body')) monthResizeObserver.observe(body);
    }

    if (isMonth) {
      renderMonthGrid(grid, allDays);
      return;
    }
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
          ? `<span class="week-hours">${esc(fmtHours(hours))}</span>`
          : `<span class="week-hours empty">—</span>`;
        const cs = day.commentsFor(t, day.dateStr);
        const commKey = `${day.dateStr}:${t.id}`;
        const commentsHtml = (showWeekComments || expandedWeekComments.has(commKey)) && cs.length ? `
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
              ${projectBadge ? projectBadge(t, true) : ''}
              <span class="week-item-title" title="${esc(t.title || tr('(ohne Titel)'))}">${esc(t.title || tr('(ohne Titel)'))}</span>
              ${hoursHtml}
              <button type="button" class="c-btn week-c-btn${cs.length ? ' has-comments' : ''}${expandedWeekComments.has(commKey) ? ' active' : ''}" data-week-comment="${commKey}" title="${tr('Kommentare')}" aria-label="${tr('Kommentare')}" aria-expanded="${expandedWeekComments.has(commKey)}">${iconSvg('message-square', 'icon-comments button-icon')}<span class="c-count">${cs.length || ''}</span></button>
            </div>
            ${commentsHtml}
          </div>`;
      }
      for (const ex of day.extras) {
        const hoursHtml = ex.hours
          ? `<span class="week-hours">${esc(fmtHours(ex.hours))}</span>`
          : `<span class="week-hours empty">—</span>`;
        itemsHtml += `
          <div class="week-item week-item-extra">
            <div class="week-item-head">
              <span class="week-item-title" title="${esc(ex.title || tr('(ohne Titel)'))}">${iconSvg('globe', 'icon-overview chip-icon')}${esc(ex.title || tr('(ohne Titel)'))}</span>
              ${hoursHtml}
            </div>
          </div>`;
      }

      dayEl.innerHTML = `
        <div class="week-day-head" role="button" tabindex="0" aria-expanded="${!collapsed}" aria-controls="week-day-${day.index}" title="${tr('Tag ein-/ausklappen')}">
          <span class="week-chevron">${iconSvg('chevron-right')}</span>
          <span class="week-day-name">${esc(day.weekday)}${day.isToday ? `<span class="week-today">${tr('Heute')}</span>` : ''}</span>
          <span class="week-day-date">${esc(fmtDate(day.dateStr))}</span>
          <span class="week-day-spacer"></span>
          ${day.totalHours > 0 ? `<span class="week-day-total">${iconSvg('clock', 'icon-hours chip-icon')}${esc(fmtHours(day.totalHours))}</span>` : ''}
        </div>
        <div class="week-day-body" id="week-day-${day.index}" role="link" tabindex="0" title="${tr('Tag öffnen')}" aria-label="${tr('Tag öffnen')}: ${esc(day.weekday)} ${esc(fmtDate(day.dateStr))}">${itemsHtml}</div>
      `;

      const head = dayEl.querySelector('.week-day-head');
      const toggleDay = () => {
        const isCollapsed = dayEl.classList.toggle('collapsed');
        head.setAttribute('aria-expanded', String(!isCollapsed));
        if (isCollapsed) collapsedWeekDays.add(day.dateStr);
        else collapsedWeekDays.delete(day.dateStr);
      };
      head.onclick = toggleDay;
      head.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleDay(); }
      };

      const openDay = () => {
        setView({ type: 'day', date: day.dateStr });
        render();
      };
      for (const btn of dayEl.querySelectorAll('.week-c-btn')) {
        btn.addEventListener('mousedown', (e) => e.stopPropagation());
        btn.onclick = (e) => {
          e.stopPropagation();
          const key = btn.dataset.weekComment;
          if (expandedWeekComments.has(key)) expandedWeekComments.delete(key);
          else expandedWeekComments.add(key);
          render();
        };
      }
      const body = dayEl.querySelector('.week-day-body');
      body.onclick = openDay;
      body.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDay(); }
      };
      grid.appendChild(dayEl);
    }
  };
}
