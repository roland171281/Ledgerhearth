'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, fmtDateShort, fmtTime, prioClass } from '../core/format.js';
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
  // „angelegt“ nur in der Aufgaben-Detailansicht; in Listen: wartet auf + fällig
  let meta = t.done ? `${tr('erledigt')} ${fmtTime(t.completedAt)}` : (t.waitingFor ? `${tr('wartet auf')} ${t.waitingFor} · ` : '');
  // Fällig bleibt rechts; ohne Fälligkeit wird der Platz reserviert (bündig untereinander)
  const dueSlot = t.done ? '' : `<span class="due-slot">${t.due ? `${iconSvg('calendar-days', 'icon-due')}${fmtDateShort(t.due)}` : ''}</span>`;
  const prio = `<span class="prio ${prioClass(t.priority)}">P${t.priority || 5}</span>`;
  // Kategorie-Icon vor der Priorität – nur in der OVERVIEW-Listenansicht (Aufgaben aus verschiedenen Listen)
  const listMeta = (getView().type === 'kanban' && getOverviewMode() === 'list') ? LISTS.find((l) => l.id === t.list) : null;
  const listIco = listMeta ? `<span class="list-ico" title="${listMeta.name}">${iconSvg(listMeta.icon, `icon-${listMeta.color}`)}</span>` : '';
  const tags = (t.tags || []).map((g) => `<span class="tag" data-tag="${g}">${g}</span>`).join('');
  const subs = subBadge(t);
  const workBtnActive = !(t.done || t.list === 'working');
  // Platzhalter (unsichtbar) halten die rechte Spalte bündig, auch wenn es keinen Arbeit-Button gibt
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
