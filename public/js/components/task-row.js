'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, fmtTime, prioClass } from '../core/format.js';
import { api } from '../core/api.js';
import { dueBadge } from './due-badge.js';
import { askConfirm } from './modals.js';
import { consumeSuppressClick } from './drag-state.js';
import { startCommentEdit } from './comment-edit.js';

export function createTaskRow({
  getView, getOverviewMode, getData, getFilterTags, setFilterTags,
  LISTS, render, openTask, completeTask, reopenTask, startWork,
  deleteTaskRemote, makeDraggable, subBadge, addComment, projectBadge, onOpenProject,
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
  const due = dueBadge(t);
  const dueSlot = due.html;
  if (due.state === 'overdue') el.classList.add('is-due-overdue');
  if (due.state === 'today') el.classList.add('is-due-today');
  const prio = `<span class="prio ${prioClass(t.priority)}">P${t.priority || 5}</span>`;
  // Category icon before the priority - only in OVERVIEW list mode (tasks from different lists)
  const listMeta = (getView().type === 'kanban' && getOverviewMode() === 'list') ? LISTS.find((l) => l.id === t.list) : null;
  const listIco = listMeta ? `<span class="list-ico" title="${listMeta.name}">${iconSvg(listMeta.icon, `icon-${listMeta.color}`)}</span>` : '';
  const tags = (t.tags || []).map((g) => `<span class="tag" data-tag="${g}">${g}</span>`).join('');
  const subs = subBadge(t);
  const proj = projectBadge ? projectBadge(t) : '';
  const workBtnActive = !(t.done || t.list === 'working');
  // Invisible placeholders keep the right column aligned even when there is no work button
  const workBtn = workBtnActive
    ? `<button class="work-btn" title="${tr('Daran arbeiten (wechsel nach WORKING ON, heute protokollieren)')}">${iconSvg('play', 'icon-work button-icon')}</button>`
    : `<button class="work-btn work-btn-hidden" tabindex="-1" aria-hidden="true">${iconSvg('play', 'icon-work button-icon')}</button>`;
  // Comment button: always visible, also without comments (count = all comments).
  const cCount = (t.comments || []).length;
  const cBtn = `<button class="c-btn task-c-btn${cCount ? ' has-comments' : ''}" title="${tr('Kommentare')}" aria-label="${tr('Kommentare')}">${iconSvg('message-square', 'icon-comments button-icon')}<span class="c-count">${cCount || ''}</span></button>`;
  el.innerHTML = `
    <div class="check" data-testid="task-check" title="${tr('Erledigt')}"></div>
    <span class="prio-slot">${listIco}${prio}</span>
    <span class="title" data-testid="task-title"></span>
    ${tags}${proj}${subs}
    <span class="meta">${meta}${dueSlot}</span>
    ${cBtn}${workBtn}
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
  const projEl = el.querySelector('.project-chip');
  if (projEl && onOpenProject) {
    projEl.onclick = (e) => { e.stopPropagation(); onOpenProject(projEl.dataset.project); };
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
  // Inline comment panel below the row (all comments, like the day view but
  // not day-scoped). Clicking the button again closes it.
  const cBtnEl = el.querySelector('.task-c-btn');
  function syncCommentBtn() {
    const n = (t.comments || []).length;
    const span = cBtnEl?.querySelector('.c-count');
    if (span) span.textContent = n || '';
    cBtnEl?.classList.toggle('has-comments', !!n);
  }
  function openCommentPanel() {
    if (el.parentElement?.querySelector('.mini-comments[data-for="' + t.id + '"]')) return;
    const panel = document.createElement('div');
    panel.className = 'mini-comments';
    panel.dataset.for = t.id;
    panel.innerHTML = `<div class="mc-list"></div><div class="mc-input-row"><input placeholder="${tr('Kommentar … (Enter)')}"><button title="${tr('Hinzufügen')}">+</button></div>`;
    el.after(panel);
    cBtnEl?.classList.add('active');
    const renderPanel = () => {
      const list = panel.querySelector('.mc-list');
      list.innerHTML = '';
      const cs = (t.comments || []).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      if (!cs.length) list.innerHTML = `<div class="add-empty">${tr('Noch keine Kommentare')}</div>`;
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
          e.preventDefault(); e.stopPropagation();
          startCommentEdit({ item, comment: c, textEl: txt, rerender: renderPanel });
        };
        const del = document.createElement('button');
        del.className = 'comment-delete-btn';
        del.title = tr('Kommentar löschen');
        del.innerHTML = iconSvg('trash-2', 'button-icon');
        del.onmousedown = (e) => e.preventDefault();
        del.onclick = (e) => {
          e.preventDefault(); e.stopPropagation();
          t.comments = (t.comments || []).filter((x) => x.id !== c.id);
          api.deleteComment(c.id).catch((err) => console.error('[deleteComment]', err));
          renderPanel(); syncCommentBtn();
        };
        item.append(txt, stamp, edit, del);
        list.appendChild(item);
      }
      syncCommentBtn();
    };
    renderPanel();
    const input = panel.querySelector('input');
    input.focus();
    const add = () => {
      if (!input.value.trim()) return;
      addComment(t, input.value);
      input.value = '';
      renderPanel();
    };
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    panel.querySelector('.mc-input-row button').onclick = add;
    panel.addEventListener('mousedown', (e) => e.stopPropagation());
  }
  cBtnEl?.addEventListener('mousedown', (e) => e.stopPropagation());
  cBtnEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    const old = el.parentElement?.querySelector('.mini-comments[data-for="' + t.id + '"]');
    if (old) { old.remove(); cBtnEl.classList.remove('active'); return; }
    openCommentPanel();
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
