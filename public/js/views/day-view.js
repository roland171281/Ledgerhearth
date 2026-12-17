'use strict';

import { api } from '../core/api.js';

import { $, i18n, tr, localDateStr, todayStr, fmtHours, fmtTime, prioClass, uid } from '../core/format.js';
import { iconSvg } from '../core/icons.js';
import { buildEditor } from '../components/rich-editor.js';
import { consumeSuppressClick } from '../components/drag-state.js';
import { collapsedDayCards } from '../core/state.js';
import { startCommentEdit } from '../components/comment-edit.js';
import { dueBadge } from '../components/due-badge.js';
import { selectToday } from '../core/today.js';
import { calendarModeToggleHtml, bindCalendarModeToggle } from '../components/calendar-mode.js';

function byPriority(a, b) {
  return (a.priority || 5) - (b.priority || 5) || a.createdAt.localeCompare(b.createdAt);
}

export function createDayView({
  getData, setView, render, LISTS, dayTasks, dayHours, getHours, toggleWorkDay,
  addComment, getTask, openTask, subBadge, projectBadge, queueMutation, cancelMutation,
  afterTaskCreated, makeDraggable,
}) {
  let pickerOutsideHandler = null; // Klick außerhalb schließt den Add-Picker
  let todayDoneExpanded = false; // ERLEDIGT starts collapsed in the today cockpit
  let showAllComments = false; // Today: one toggle for all inline comment panels

function renderDay(main, dateStr) {
  const isToday = dateStr === todayStr();
  const todayGroups = isToday ? selectToday(getData().tasks.filter((t) => t.owned !== false), dateStr) : null;
  const { done, worked } = dayTasks(dateStr);

  function countCommentTasks() {
    if (!todayGroups) return 0;
    return [...todayGroups.overdue, ...todayGroups.dueToday, ...todayGroups.working, ...todayGroups.worked, ...done]
      .filter((t) => (t.comments || []).some((c) => c.createdAt.startsWith(dateStr))).length;
  }
  const d = new Date(dateStr + 'T12:00:00');
  const prev = localDateStr(new Date(d.getTime() - 864e5));
  const next = localDateStr(new Date(d.getTime() + 864e5));

  main.innerHTML = `
    <div class="day-head">
      <button class="day-nav" id="d-prev">‹</button>
      <div>
        <h1>${isToday ? tr('Heute · ') : ''}${new Intl.DateTimeFormat(i18n.getLocale(), { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(d)}</h1>
        <div class="subtitle">${tr('{done} erledigt · {worked} bearbeitet', { done: done.length, worked: worked.length + ((getData().days[dateStr] || {}).extras || []).length })}</div>
      </div>
      <button class="day-nav" id="d-next">›</button>
      <span class="day-head-spacer"></span>
      ${calendarModeToggleHtml('day')}
      <span class="day-total" id="day-total" title="${tr('Gesamtstunden an diesem Tag (Aufgaben + Sonstiges)')}"></span>
    </div>

    <section class="day-card dc-work" data-card="work">
      <div class="day-card-head" role="button" tabindex="0">
        <span class="dc-chev" aria-hidden="true">▾</span>
        <h3>${iconSvg('wrench', 'icon-working section-icon')}${tr('AUFGABEN')}</h3>
        <span class="dc-spacer"></span>
        <span class="dc-badge" id="worked-total"></span>
        ${isToday ? `<button type="button" class="pill comments-toggle${showAllComments ? ' active' : ''}${countCommentTasks() === 0 ? ' empty' : ''}" id="day-comments-toggle" aria-pressed="${showAllComments}" title="${tr('Alle Kommentare ein-/ausblenden')}">${iconSvg('message-square', 'icon-comments button-icon')} ${tr('Kommentare')}<span class="comments-toggle-count">${countCommentTasks()}</span></button>` : ''}
        <span class="dc-count" title="${tr('Aufgaben an diesem Tag')}">${isToday ? todayGroups.total + done.length : worked.length}</span>
      </div>
      <div class="day-card-body">
        <div id="sec-worked"></div>
        <div class="add-work-row">
          <div class="add-picker" id="add-picker">
            <button class="add-toggle" id="add-toggle">${tr('+ Aufgabe zu diesem Tag hinzufügen …')}</button>
            <div class="add-panel" id="add-panel" style="display:none">
              <input id="add-search" placeholder="${tr('Suchen …')}" autocomplete="off" spellcheck="false" />
              <div id="add-groups"></div>
            </div>
          </div>
        </div>
      </div>
    </section>
    <section class="day-card dc-extras" data-card="extras">
      <div class="day-card-head" role="button" tabindex="0">
        <span class="dc-chev" aria-hidden="true">▾</span>
        <h3>${iconSvg('globe', 'icon-overview section-icon')}${tr('Sonstiges (ohne Task)')}</h3>
        <span class="dc-spacer"></span>
        <span class="dc-badge" id="extras-total"></span>
        <span class="dc-count" id="extras-count" title="${tr('Einträge ohne Aufgabe')}">${((getData().days[dateStr] || {}).extras || []).length}</span>
      </div>
      <div class="day-card-body">
        <div id="sec-extras"></div>
        <div class="add-extra-row">
          <input id="extra-input" placeholder="${tr('Was war es? z.B. SCRUM RETRO, Meeting, Support … (Enter)')}" />
          <input id="extra-hours" type="number" min="0" max="24" step="0.25" value="0" aria-label="${tr('Dauer (Stunden)')}" />
          <button id="extra-add">${tr('+ Eintrag')}</button>
        </div>
        <div class="add-picker project-time-picker">
          <button type="button" class="add-toggle" id="project-time-toggle">${tr('+ Projekt zu diesem Tag hinzufügen …')}</button>
          <div class="add-panel" id="project-time-panel" style="display:none">
            <input id="project-time-search" placeholder="${tr('Projekte suchen …')}" autocomplete="off" spellcheck="false" />
            <div id="project-time-list"></div>
          </div>
        </div>
      </div>
    </section>
    <section class="day-card dc-notes" data-card="notes">
      <div class="day-card-head" role="button" tabindex="0">
        <span class="dc-chev" aria-hidden="true">▾</span>
        <h3>${iconSvg('file-text', 'icon-notes section-icon')}${tr('Notizen zum Tag')}</h3>
        <span class="dc-spacer"></span>
        <button class="notes-head-btn" id="day-notes-expand" data-testid="notes-expand" title="${tr('Notizen maximieren')}" aria-label="${tr('Notizen maximieren')}">${iconSvg('maximize-2')}</button>
      </div>
      <div class="day-card-body">
        <div id="day-editor"></div>
      </div>
    </section>
    ${isToday ? '' : `<section class="day-card dc-done" data-card="done">
      <div class="day-card-head" role="button" tabindex="0">
        <span class="dc-chev" aria-hidden="true">▾</span>
        <h3>${iconSvg('circle-check', 'icon-done section-icon')}${tr('Erledigt an diesem Tag')}</h3>
        <span class="dc-spacer"></span>
        <span class="dc-count" title="${tr('Erledigte Aufgaben')}">${done.length}</span>
      </div>
      <div class="day-card-body">
        <div id="sec-done"></div>
      </div>
    </section>`}
    <div class="overlay-backdrop" id="day-notes-overlay" data-testid="notes-overlay" hidden>
      <div class="overlay-card notes-overlay-card">
        <div class="overlay-head">
          <h3>${iconSvg('file-text', 'icon-notes section-icon')}${tr('Notizen zum Tag')}</h3>
          <span class="spacer"></span>
          <button class="notes-head-btn" id="day-notes-minimize" data-testid="notes-minimize" title="${tr('Notizen verkleinern')}" aria-label="${tr('Notizen verkleinern')}">${iconSvg('minimize-2')}</button>
        </div>
        <div class="notes-overlay-body" id="day-notes-overlay-body"></div>
      </div>
    </div>
  `;

  // Expand/collapse cards (state survives re-renders)
  for (const head of main.querySelectorAll('.day-card-head')) {
    const card = head.parentElement;
    const id = card.dataset.card;
    const isDoneCard = id === 'done';
    const apply = () => {
      const collapsed = isDoneCard && isToday ? !todayDoneExpanded : collapsedDayCards.has(id);
      card.classList.toggle('collapsed', collapsed);
      head.setAttribute('aria-expanded', String(!collapsed));
    };
    apply();
    const toggle = () => {
      if (isDoneCard && isToday) todayDoneExpanded = !todayDoneExpanded;
      else if (collapsedDayCards.has(id)) collapsedDayCards.delete(id);
      else collapsedDayCards.add(id);
      apply();
    };
    head.onclick = toggle;
    head.onkeydown = (e) => {
      if (e.target !== head) return; // nested buttons (e.g. notes maximize) keep their own keys
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    };
  }

  const commentsToggle = $('#day-comments-toggle');
  commentsToggle?.addEventListener('click', (e) => {
    e.stopPropagation();
    showAllComments = !showAllComments;
    commentsToggle.classList.toggle('active', showAllComments);
    commentsToggle.setAttribute('aria-pressed', String(showAllComments));
    renderAllComments();
  });

  function updateCommentsToggle() {
    const btn = $('#day-comments-toggle');
    if (!btn) return;
    const count = countCommentTasks();
    btn.querySelector('.comments-toggle-count').textContent = count;
    btn.classList.toggle('empty', count === 0);
  }

  function openCommentPanel(row, t) {
    const container = row.parentElement;
    if (container.querySelector('.mini-comments[data-for="' + t.id + '"]')) return;
    const panel = document.createElement('div');
    panel.className = 'mini-comments';
    panel.dataset.for = t.id;
    panel.innerHTML = `<div class="mc-list"></div><div class="mc-input-row"><input placeholder="Kommentar … (Enter)"><button title="Hinzufügen">+</button></div>`;
    row.after(panel);
    row.querySelector('.c-btn')?.classList.add('active');
    const renderPanel = () => {
      const list = panel.querySelector('.mc-list');
      list.innerHTML = '';
      const cs = (t.comments || []).filter((c) => c.createdAt.startsWith(dateStr));
      if (!cs.length) list.innerHTML = '<div class="add-empty">keine Kommentare an diesem Tag</div>';
      for (const c of cs.slice(-5).reverse()) {
        const item = document.createElement('div');
        item.className = 'mc-item';
        const txt = document.createElement('span'); txt.className = 't'; txt.textContent = c.text;
        const stamp = document.createElement('span'); stamp.className = 'stamp'; stamp.textContent = fmtTime(c.createdAt);
        const edit = document.createElement('button');
        edit.className = 'comment-edit-btn';
        edit.title = tr('Kommentar bearbeiten');
        edit.innerHTML = iconSvg('pencil-line', 'button-icon');
        edit.onmousedown = (e) => e.preventDefault();
        edit.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          startCommentEdit({ item, comment: c, textEl: txt, rerender: renderPanel });
        };
        const del = document.createElement('button');
        del.className = 'comment-delete-btn';
        del.title = tr('Kommentar löschen');
        del.innerHTML = iconSvg('trash-2', 'button-icon');
        del.onmousedown = (e) => e.preventDefault();
        del.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          t.comments = (t.comments || []).filter((x) => x.id !== c.id);
          api.deleteComment(c.id).catch((err) => console.error('[deleteComment]', err));
          renderPanel();
          updateCommentsToggle();
        };
        item.append(txt, stamp, edit, del);
        list.appendChild(item);
      }
      const btn = row.querySelector('.c-btn');
      if (btn) { btn.innerHTML = iconSvg('message-square', 'icon-comments button-icon') + `<span class="c-count">${cs.length || ''}</span>`; btn.classList.toggle('has-comments', !!cs.length); btn.title = tr('Kommentare an diesem Tag'); }
    };
    renderPanel();
    const input = panel.querySelector('input');
    input.focus();
    const add = () => {
      if (!input.value.trim()) return;
      addComment(t, input.value, dateStr);
      input.value = '';
      renderPanel();
      updateCommentsToggle();
    };
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    panel.querySelector('.mc-input-row button').onclick = add;
    panel.addEventListener('mousedown', (e) => e.stopPropagation());
  }

  function renderAllComments() {
    const root = $('#sec-worked');
    if (!root) return;
    root.querySelectorAll('.mini-comments').forEach((x) => x.remove());
    root.querySelectorAll('.c-btn.active').forEach((x) => x.classList.remove('active'));
    if (!showAllComments) return;
    for (const row of root.querySelectorAll('.mini-task[data-task-id]')) {
      const t = getTask(row.dataset.taskId);
      if (!t) continue;
      const count = (t.comments || []).filter((c) => c.createdAt.startsWith(dateStr)).length;
      if (count) openCommentPanel(row, t);
    }
  }

  const makeTaskRow = (t, isDone) => {
    const row = document.createElement('div');
    row.className = 'mini-task' + (t.done ? ' done' : '');
    if (isDone) row.classList.add('is-done');
    row.dataset.taskId = t.id;
    const stamp = isDone && t.completedAt ? `<span class="stamp">${fmtTime(t.completedAt)}</span>`
      : `<span class="stamp">in ${LISTS.find((l) => l.id === t.list)?.name || t.list}</span>`;
    const due = dueBadge(t, { compact: true });
    // Also done tasks need an hours field: a task may be completed before its
    // time is recorded, and it then only appears in the ERLEDIGT section.
    const hours = `<span class="hours-wrap" title="${tr('Stunden an diesem Tag (Mausrad = ±0,5h)')}">
      <input class="hours-input" type="text" inputmode="decimal" data-id="${t.id}" data-date="${dateStr}"
             value="${fmtHours(getHours(t, dateStr)).slice(0, -1)}" /> h</span>`;
    const cCount = (t.comments || []).filter((c) => c.createdAt.startsWith(dateStr)).length;
    // Done tasks keep their comments too: the button also reserves the same
    // width as open rows so the hours inputs stay aligned.
    const cBtn = `<button class="c-btn${cCount ? ' has-comments' : ''}" title="${tr('Kommentare an diesem Tag')}" aria-label="${tr('Kommentare an diesem Tag')}">${iconSvg('message-square', 'icon-comments button-icon')}<span class="c-count">${cCount || ''}</span></button>`;
    const subsBadge = subBadge(t);
    const projBadge = projectBadge ? projectBadge(t, true) : ''; // compact dot: HEUTE rows stay compact
    // Keep the due badge directly left of the hours input, even when subtasks are present.
    row.innerHTML = `<span class="t"></span>${projBadge}${stamp}${subsBadge}${due.html}${hours}${cBtn}<button class="mini-x" title="${tr('Aus diesem Tag ausblenden')}">✕</button>`;
    row.querySelector('.t').textContent = t.title;
    row.querySelector('.mini-x').onclick = (e) => {
      e.stopPropagation();
      toggleWorkDay(t, dateStr, false);
      render();
    };
    // Do not treat input fields in the row as a drag/click on the task
    row.querySelector('.hours-input')?.addEventListener('mousedown', (e) => e.stopPropagation());
    row.querySelector('.hours-input')?.addEventListener('click', (e) => e.stopPropagation());
    // Expand/collapse the selected day's comments inline
    row.querySelector('.c-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const old = row.parentElement.querySelector('.mini-comments[data-for="' + t.id + '"]');
      if (old) { old.remove(); row.querySelector('.c-btn')?.classList.remove('active'); return; }
      openCommentPanel(row, t);
    });
    row.onclick = () => {
      if (consumeSuppressClick()) return;
      openTask(t.id);
    };
    makeDraggable(row, t);
    return row;
  };

  const fill = (elId, arr, isDone) => {
    const el = $(elId);
    el.innerHTML = '';
    for (const t of arr) el.appendChild(makeTaskRow(t, isDone));
  };

  const renderTodayGroups = () => {
    const el = $('#sec-worked');
    el.innerHTML = '';
    const groups = [
      { key: 'overdue', label: tr('ÜBERFÄLLIG'), dot: 'danger', tasks: todayGroups.overdue },
      { key: 'due', label: tr('HEUTE FÄLLIG'), dot: 'warn', tasks: todayGroups.dueToday },
      { key: 'working', label: tr('IN ARBEIT'), dot: 'working', tasks: todayGroups.working },
      { key: 'worked', label: tr('HEUTE BEARBEITET'), dot: 'worked', tasks: todayGroups.worked },
      { key: 'project', label: tr('PROJEKTARBEIT'), dot: 'accent', tasks: worked.filter((t) => t.owned === false && t.projectId) },
      { key: 'done', label: tr('ERLEDIGT'), dot: 'done', tasks: done },
    ];
    for (const g of groups) {
      if (!g.tasks.length) continue;
      const group = document.createElement('div');
      group.className = 'today-group';
      group.dataset.group = g.key;
      group.innerHTML = `<div class="today-group-head"><span class="today-dot ${g.dot}"></span>${g.label}<span class="today-count">${g.tasks.length}</span></div>`;
      for (const t of g.tasks) {
        const isDoneGroup = g.key === 'done';
        const row = makeTaskRow(t, isDoneGroup);
        row.classList.add('today-task');
        if (g.key === 'overdue') row.classList.add('is-overdue');
        if (g.key === 'due') row.classList.add('is-due-today');
        if (g.key === 'working') row.classList.add('is-working');
        if (g.key === 'worked') row.classList.add('is-worked');
        if (g.key === 'project') row.classList.add('is-project-work');
        if (isDoneGroup) row.classList.add('is-done');
        group.appendChild(row);
      }
      el.appendChild(group);
    }
  };

  if (isToday) {
    renderTodayGroups();
    if (showAllComments) renderAllComments();
  } else {
    fill('#sec-worked', worked, false);
    fill('#sec-done', done, true);
  }



  // Time tracking: mouse wheel = ±0.5h, typing free-form (rounded to 0.25h)
  const updateHoursTotal = () => {
    // Task hours (Σ on the TASKS card), including tasks that just got their
    // first hour today (they are not in the initial `worked` snapshot yet).
    const workedSum = getData().tasks.reduce((sum, t) =>
      sum + ((t.workDays || []).includes(dateStr) ? getHours(t, dateStr) : 0), 0);
    const el = $('#worked-total');
    if (el) el.textContent = workedSum > 0 ? 'Σ ' + fmtHours(workedSum) : '';
    // Total hours of the day (tasks + extras) - large in the day header
    const total = dayHours(dateStr);
    const tot = $('#day-total');
    if (tot) {
      const empty = !(total > 0);
      tot.classList.toggle('empty', empty);
      tot.innerHTML = `${empty ? '0h' : fmtHours(total)}<small>gesamt</small>`;
    }
  };
  for (const inp of document.querySelectorAll('#sec-worked .hours-input, #sec-done .hours-input')) {
    const t = getTask(inp.dataset.id);
    if (!t) continue;
    const setHours = (v) => {
      v = Math.max(0, Math.min(24, Math.round(v * 10) / 10));
      t.workHours = t.workHours || {};
      t.workDays = t.workDays || [];
      if (v > 0) {
        t.workHours[dateStr] = v;
        if (!t.workDays.includes(dateStr)) t.workDays.push(dateStr);
      } else {
        delete t.workHours[dateStr];
        t.workDays = t.workDays.filter((d) => d !== dateStr);
      }
      inp.value = fmtHours(v).slice(0, -1);
      updateHoursTotal();
      queueMutation('work:' + t.id + ':' + dateStr, (opts) =>
        afterTaskCreated(t.id, () => v > 0
          ? api.setWork(t.id, dateStr, v, opts)
          : api.deleteWork(t.id, dateStr)), 150);
    };
    inp.addEventListener('wheel', (e) => {
      e.preventDefault();
      const cur = parseFloat(inp.value.replace(',', '.')) || 0;
      setHours(cur + (e.deltaY < 0 ? 0.5 : -0.5));
    }, { passive: false });
    inp.addEventListener('change', () => {
      setHours(parseFloat(inp.value.replace(',', '.')) || 0);
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        setHours(parseFloat(inp.value.replace(',', '.')) || 0);
        inp.blur();
      }
    });
  }
  updateHoursTotal();

  // Extras (without a task): title + hours, day-local in getData().days
  const getExtras = () => (getData().days[dateStr] && getData().days[dateStr].extras) || [];
  const updateExtrasTotal = () => {
    const el = $('#extras-total');
    if (el) {
      const sum = getExtras().reduce((s, x) => s + (x.hours || 0), 0);
      el.textContent = sum > 0 ? 'Σ ' + fmtHours(sum) : '';
    }
    const cnt = $('#extras-count');
    if (cnt) cnt.textContent = getExtras().length;
    // Day total (Σ in the TASKS heading) also includes "extras" - update immediately
    updateHoursTotal();
  };
  const fillExtras = () => {
    const el = $('#sec-extras');
    el.innerHTML = '';
    const extras = getExtras();
    if (!extras.length) el.innerHTML = '';
    for (const x of extras) {
      const hist = !!x.historical;
      const row = document.createElement('div');
      row.className = 'mini-task extra-row' + (hist ? ' historical' : '');
      row.innerHTML = `<span class="t"></span>
        ${x.projectId ? '<span class="extra-project"></span>' : ''}
        <span class="hours-wrap" title="${tr('Stunden (Mausrad = ±0,5h)')}">
          <input class="hours-input extra-hours" type="text" inputmode="decimal" data-xid="${x.id}"
                 value="${fmtHours(x.hours || 0).slice(0, -1)}" ${hist ? 'readonly' : ''} /> h</span>
        ${hist ? '' : '<button class="mini-x" title="' + tr('Eintrag löschen') + '">✕</button>'}`;
      const tEl = row.querySelector('.t');
      tEl.textContent = x.title;
      const projectEl = row.querySelector('.extra-project');
      if (projectEl) projectEl.textContent = (getData().projects || []).find((p) => p.id === x.projectId)?.name || '';
      if (hist) {
        tEl.title = tr('Historische Arbeit an einer nicht mehr sichtbaren Aufgabe');
      } else {
        tEl.contentEditable = 'true';
        tEl.spellcheck = false;
        tEl.oninput = () => {
          x.title = tEl.textContent.trim();
          queueMutation('extra-title:' + x.id, (opts) => api.patchExtra(x.id, { title: x.title }, opts));
        };
        tEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); tEl.blur(); } };
        row.querySelector('.mini-x').onclick = () => {
          const dd = getData().days[dateStr];
          dd.extras = (dd.extras || []).filter((z) => z.id !== x.id);
          if (!dd.extras.length) delete dd.extras;
          cancelMutation('extra-title:' + x.id);
          cancelMutation('extra-hours:' + x.id);
          api.deleteExtra(x.id).catch((e) => console.error('[deleteExtra]', e));
          render();
        };
      }
      el.appendChild(row);
    }
    for (const inp of el.querySelectorAll('.extra-hours')) {
      const x = getExtras().find((z) => z.id === inp.dataset.xid);
      if (!x || x.historical) continue;
      const setHours = (v) => {
        v = Math.max(0, Math.min(24, Math.round(v * 10) / 10));
        x.hours = v;
        inp.value = fmtHours(v).slice(0, -1);
        updateExtrasTotal();
        queueMutation('extra-hours:' + x.id, (opts) => api.patchExtra(x.id, { hours: x.hours }, opts), 150);
      };
      inp.addEventListener('wheel', (e) => {
        e.preventDefault();
        const cur = parseFloat(inp.value.replace(',', '.')) || 0;
        setHours(cur + (e.deltaY < 0 ? 0.5 : -0.5));
      }, { passive: false });
      inp.addEventListener('change', () => {
        setHours(parseFloat(inp.value.replace(',', '.')) || 0);
      });
    }
    updateExtrasTotal();
  };
  fillExtras();
  const addExtra = () => {
    const v = $('#extra-input').value.trim();
    if (!v) return;
    getData().days[dateStr] = getData().days[dateStr] || {};
    getData().days[dateStr].extras = getData().days[dateStr].extras || [];
    const hours = Math.max(0, Math.min(24, Math.round((parseFloat($('#extra-hours')?.value) || 0) * 10) / 10));
    const ex = { id: uid(), title: v, hours, projectId: null };
    getData().days[dateStr].extras.push(ex);
    api.addExtra(dateStr, ex).catch((e) => console.error('[addExtra]', e));
    render();
    $('#extra-input')?.focus();
  };
  $('#extra-add').onclick = addExtra;
  $('#extra-input').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addExtra(); } };

  // Project time: add a project as a diary extra, then edit title/hours inline.
  const projectTimeToggle = $('#project-time-toggle');
  const projectTimePanel = $('#project-time-panel');
  const projectTimeSearch = $('#project-time-search');
  const projectTimeList = $('#project-time-list');
  const renderProjectTimeList = (query = '') => {
    const ql = String(query || '').trim().toLowerCase();
    projectTimeList.innerHTML = '';
    for (const project of (getData().projects || []).filter((p) => !ql || p.name.toLowerCase().includes(ql))) {
      const item = document.createElement('div');
      item.className = 'add-item';
      item.innerHTML = `<span class="t"></span>`;
      item.querySelector('.t').textContent = project.name;
      item.onclick = () => {
        const day = getData().days[dateStr] || (getData().days[dateStr] = { notes: '' });
        day.extras = day.extras || [];
        const ex = { id: uid(), title: project.name, hours: 0, projectId: project.id };
        day.extras.push(ex);
        api.addExtra(dateStr, ex).catch((e) => console.error('[addExtra]', e));
        projectTimePanel.style.display = 'none';
        render();
      };
      projectTimeList.appendChild(item);
    }
    if (!projectTimeList.children.length) projectTimeList.innerHTML = `<div class="add-empty">${tr('Keine Projekte gefunden.')}</div>`;
  };
  projectTimeToggle.onclick = () => {
    const show = projectTimePanel.style.display === 'none';
    projectTimePanel.style.display = show ? '' : 'none';
    if (show) {
      projectTimeSearch.value = '';
      renderProjectTimeList('');
      projectTimeSearch.focus();
    }
  };
  projectTimeSearch.oninput = () => renderProjectTimeList(projectTimeSearch.value);

  // Picker: text search + expandable categories (WORKING ON first, then a divider)
  const GROUP_ORDER = ['working', 'inbox', 'backlog', 'waiting', 'done'];
  const panel = $('#add-panel');
  const toggle = $('#add-toggle');
  const search = $('#add-search');
  const groupsEl = $('#add-groups');

  const renderAddGroups = (q) => {
    const ql = (q || '').trim().toLowerCase();
    // Do not offer tasks that are already visible in this day view. For today
    // that includes the planning groups (overdue/due/working/worked), not only
    // tasks with logged hours.
    const visible = isToday
      ? [...todayGroups.overdue, ...todayGroups.dueToday, ...todayGroups.working, ...todayGroups.worked, ...worked]
      : worked;
    const taken = new Set([...visible, ...done].map((t) => t.id));
    groupsEl.innerHTML = '';
    GROUP_ORDER.forEach((gid, idx) => {
      const meta = LISTS.find((l) => l.id === gid);
      const tasks = getData().tasks
        .filter((t) => t.list === gid && !taken.has(t.id))
        .filter((t) => !ql || (t.title || '').toLowerCase().includes(ql))
        .sort(byPriority);
      if (ql && !tasks.length) return; // bei Suche nur Gruppen mit Treffern zeigen
      const grp = document.createElement('div');
      const open = ql ? true : gid === 'working'; // WORKING ON zuerst ausgeklappt, bei Suche alles
      grp.className = 'add-group' + (open ? ' open' : '');
      const head = document.createElement('div');
      head.className = 'add-group-head';
      head.innerHTML = `<span class="caret-mini">${open ? '▾' : '▸'}</span><span>${iconSvg(meta.icon, `icon-${meta.color} button-icon`)} ${meta.name}</span><span class="kcount">${tasks.length}</span>`;
      const list = document.createElement('div');
      list.className = 'add-group-list';
      list.style.display = open ? '' : 'none';
      if (!tasks.length) {
        list.innerHTML = '<div class="add-empty">keine Treffer</div>';
      } else {
        for (const t of tasks) {
          const item = document.createElement('div');
          item.className = 'add-item';
          item.innerHTML = `<span class="t"></span><span class="prio ${prioClass(t.priority)}">P${t.priority || 5}</span>`;
          item.querySelector('.t').textContent = t.title;
          item.onclick = () => {
            toggleWorkDay(t, dateStr, true);
            render();
          };
          list.appendChild(item);
        }
      }
      head.onclick = () => {
        const isOpen = grp.classList.toggle('open');
        list.style.display = isOpen ? '' : 'none';
        head.querySelector('.caret-mini').textContent = isOpen ? '▾' : '▸';
      };
      grp.appendChild(head);
      grp.appendChild(list);
      groupsEl.appendChild(grp);
      if (gid === 'working') {
        const div = document.createElement('div');
        div.className = 'add-divider';
        groupsEl.appendChild(div);
      }
    });
    // Project tasks are a second, explicit source for time booking. They are
    // grouped by project and never enter the personal GTD lists.
    const projects = (getData().projects || []);
    const projectGroups = [];
    for (const project of projects) {
      const projectMatch = !ql || String(project.name || '').toLowerCase().includes(ql);
      const tasks = getData().tasks
        .filter((t) => t.projectId === project.id && !taken.has(t.id))
        .filter((t) => projectMatch || (t.title || '').toLowerCase().includes(ql))
        .sort(byPriority);
      if (tasks.length) projectGroups.push({ project, tasks });
    }
    if (projectGroups.length) {
      const divider = document.createElement('div');
      divider.className = 'add-divider';
      groupsEl.appendChild(divider);
      const root = document.createElement('div');
      const rootOpen = !!ql;
      root.className = 'add-group add-project-root' + (rootOpen ? ' open' : '');
      const rootHead = document.createElement('div');
      rootHead.className = 'add-group-head add-project-root-head';
      rootHead.innerHTML = `<span class="caret-mini">${rootOpen ? '▾' : '▸'}</span><span>${iconSvg('folder', 'icon-projects button-icon')} ${tr('PROJEKTE')}</span><span class="kcount">${projectGroups.length}</span>`;
      const rootList = document.createElement('div');
      rootList.className = 'add-group-list add-project-list';
      rootList.style.display = rootOpen ? '' : 'none';
      for (const { project, tasks } of projectGroups) {
        const projectGroup = document.createElement('div');
        const projectOpen = !!ql;
        projectGroup.className = 'add-group add-project-group' + (projectOpen ? ' open' : '');
        const projectHead = document.createElement('div');
        projectHead.className = 'add-group-head add-project-head';
        projectHead.innerHTML = `<span class="caret-mini">${projectOpen ? '▾' : '▸'}</span><span>${iconSvg('folder', 'icon-projects button-icon')} <span class="add-project-name"></span></span><span class="kcount">${tasks.length}</span>`;
        projectHead.querySelector('.add-project-name').textContent = project.name;
        const taskList = document.createElement('div');
        taskList.className = 'add-group-list';
        taskList.style.display = projectOpen ? '' : 'none';
        for (const t of tasks) {
          const item = document.createElement('div');
          item.className = 'add-item';
          item.innerHTML = `<span class="t"></span><span class="add-owner"></span><span class="prio ${prioClass(t.priority)}">P${t.priority || 5}</span>`;
          item.querySelector('.t').textContent = t.title || tr('(ohne Titel)');
          item.querySelector('.add-owner').textContent = t.ownerName || '';
          item.onclick = () => {
            toggleWorkDay(t, dateStr, true);
            render();
          };
          taskList.appendChild(item);
        }
        projectHead.onclick = () => {
          const isOpen = projectGroup.classList.toggle('open');
          taskList.style.display = isOpen ? '' : 'none';
          projectHead.querySelector('.caret-mini').textContent = isOpen ? '▾' : '▸';
        };
        projectGroup.append(projectHead, taskList);
        rootList.appendChild(projectGroup);
      }
      rootHead.onclick = () => {
        const isOpen = root.classList.toggle('open');
        rootList.style.display = isOpen ? '' : 'none';
        rootHead.querySelector('.caret-mini').textContent = isOpen ? '▾' : '▸';
      };
      root.append(rootHead, rootList);
      groupsEl.appendChild(root);
    }
    if (!groupsEl.children.length) groupsEl.innerHTML = '<div class="add-empty">keine Treffer</div>';
  };

  toggle.onclick = () => {
    const show = panel.style.display === 'none';
    panel.style.display = show ? '' : 'none';
    if (show) { renderAddGroups(''); search.value = ''; search.focus(); }
  };
  search.oninput = () => renderAddGroups(search.value);
  if (pickerOutsideHandler) document.removeEventListener('mousedown', pickerOutsideHandler);
  pickerOutsideHandler = (e) => {
    if (panel.style.display !== 'none' && !$('#add-picker').contains(e.target)) panel.style.display = 'none';
  };
  document.addEventListener('mousedown', pickerOutsideHandler);

  $('#d-prev').onclick = () => { setView({ type: 'day', date: prev }); render(); };
  $('#d-next').onclick = () => { setView({ type: 'day', date: next }); render(); };
  bindCalendarModeToggle(main, { mode: 'day', date: dateStr, setView, render });

  const day = getData().days[dateStr] || (getData().days[dateStr] = { notes: '' });
  buildEditor($('#day-editor'), () => day.notes, (html) => {
    day.notes = html;
    queueMutation('day-notes:' + dateStr, (opts) => api.setDayNotes(dateStr, day.notes, opts));
  });

  // Notes maximize into an overlay (same pattern as the task overlay). The
  // editor DOM is moved, so toolbar, image handling and selection keep working.
  const notesBody = main.querySelector('[data-card="notes"] .day-card-body');
  const notesOverlay = $('#day-notes-overlay');
  const notesEditor = $('#day-editor');
  const notesExpand = $('#day-notes-expand');
  const notesMinimize = $('#day-notes-minimize');
  const openNotes = () => {
    if (!notesOverlay || !notesEditor) return;
    notesOverlay.hidden = false;
    $('#day-notes-overlay-body').appendChild(notesEditor);
    notesOverlay.querySelector('.editor')?.focus();
  };
  const closeNotes = () => {
    if (!notesOverlay || notesOverlay.hidden) return;
    notesBody.appendChild(notesEditor);
    notesOverlay.hidden = true;
    notesExpand?.focus();
  };
  notesExpand?.addEventListener('click', (e) => {
    e.stopPropagation(); // header click would collapse the card
    openNotes();
  });
  notesMinimize?.addEventListener('click', closeNotes);
  notesOverlay?.addEventListener('click', (e) => {
    if (e.target === notesOverlay) closeNotes();
  });
  notesOverlay?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeNotes();
  });
}




  return renderDay;
}
