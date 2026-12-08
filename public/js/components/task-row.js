'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, i18n, fmtDate, fmtDateShort, fmtTime, todayStr, prioClass } from '../core/format.js';
import { dueDateInfo, parseDueDate } from '../core/due-date.js';
import { askConfirm } from './modals.js';
import { consumeSuppressClick } from './drag-state.js';

export function createTaskRow({
  getView, getOverviewMode, getData, getFilterTags, setFilterTags,
  LISTS, render, openTask, completeTask, reopenTask, startWork,
  deleteTaskRemote, makeDraggable, subBadge,
}) {
function taskRow(t) {
  const el = document.createElement('div');
  el.dataset.testid = 'task-row';
  el.dataset.taskId = t.id;
  el.className = 'task' + (t.done ? ' done' : '') +
    (getView().type === 'list' && getView().list === 'working' ? ' always-work' : '');
  // "created" only in the task detail view; in lists: waiting for + due
  let meta = t.done ? `${tr('erledigt')} ${fmtTime(t.completedAt)}` : (t.waitingFor ? `${tr('wartet auf')} ${t.waitingFor} · ` : '');
  // Due stays on the right; without a due date the space is reserved (aligned with each other).
  // A due date is a deadline: relative label + full date in the accessible title.
  const dueInfo = !t.done && t.due ? dueDateInfo(t.due, todayStr(), {
    dateShort: fmtDateShort,
    dateLong: fmtDate,
    weekdayShort: (iso) => i18n.formatWeekdayShort(parseDueDate(iso)),
    overdueLabel: tr('Überfällig'),
    todayLabel: tr('Heute'),
    tomorrowLabel: tr('Morgen'),
    dueLabel: tr('Fällig'),
  }) : null;
  const dueIcon = dueInfo && dueInfo.state === 'overdue' ? 'alert-triangle' : 'calendar-days';
  const dueSlot = `<span class="due-slot${dueInfo ? ` due-${dueInfo.state}` : ''}"${dueInfo ? ` title="${dueInfo.title}" aria-label="${dueInfo.title}"` : ''}>${dueInfo ? `${iconSvg(dueIcon, 'icon-due')}${dueInfo.label}` : ''}</span>`;
  if (dueInfo && dueInfo.state === 'overdue') el.classList.add('is-due-overdue');
  if (dueInfo && dueInfo.state === 'today') el.classList.add('is-due-today');
  const prio = `<span class="prio ${prioClass(t.priority)}">P${t.priority || 5}</span>`;
  // Category icon before the priority - only in OVERVIEW list mode (tasks from different lists)
  const listMeta = (getView().type === 'kanban' && getOverviewMode() === 'list') ? LISTS.find((l) => l.id === t.list) : null;
  const listIco = listMeta ? `<span class="list-ico" title="${listMeta.name}">${iconSvg(listMeta.icon, `icon-${listMeta.color}`)}</span>` : '';
  const tags = (t.tags || []).map((g) => `<span class="tag" data-tag="${g}">${g}</span>`).join('');
  const subs = subBadge(t);
  const workBtnActive = !(t.done || t.list === 'working');
  // Invisible placeholders keep the right column aligned even when there is no work button
  const workBtn = workBtnActive
    ? `<button class="work-btn" title="${tr('Daran arbeiten (wechsel nach WORKING ON, heute protokollieren)')}">${iconSvg('play', 'icon-work button-icon')}</button>`
    : `<button class="work-btn work-btn-hidden" tabindex="-1" aria-hidden="true">${iconSvg('play', 'icon-work button-icon')}</button>`;
  el.innerHTML = `
    <div class="check" data-testid="task-check" title="${tr('Erledigt')}"></div>
    <span class="prio-slot">${listIco}${prio}</span>
    <span class="title" data-testid="task-title"></span>
    ${tags}${subs}
    <span class="meta">${meta}${dueSlot}</span>
    ${workBtn}
    <button class="del" title="${tr('Löschen')}">${iconSvg('trash-2', 'icon-danger button-icon')}</button>
  `;
  el.querySelector('.title').textContent = t.title;
  for (const g of el.querySelectorAll('.tag')) {
    g.onclick = (e) => {
      e.stopPropagation();
      const tag = g.dataset.tag;
      const currentTags = getFilterTags();
      setFilterTags(currentTags.includes(tag) ? currentTags.filter((x) => x !== tag) : [...currentTags, tag]);
      render();
    };
  }
  el.querySelector('.check').onclick = (e) => {
    e.stopPropagation();
    if (t.done) reopenTask(t); else completeTask(t);
    render();
  };
  el.querySelector('.del').onclick = (e) => {
    e.stopPropagation();
    askConfirm(tr('Aufgabe „{title}“ wirklich löschen?', { title: t.title || tr('(ohne Titel)') }), () => {
      getData().tasks = getData().tasks.filter((x) => x.id !== t.id);
      deleteTaskRemote(t.id); render();
    }, tr('Löschen'));
  };
  el.querySelector('.work-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    startWork(t);
    render();
  });
  el.onclick = () => {
    if (consumeSuppressClick()) return;
    openTask(t.id);
  };
  makeDraggable(el, t);
  return el;
}


  return taskRow;
}
