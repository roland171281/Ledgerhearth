'use strict';

import { setSuppressNextClick } from './drag-state.js';

export function createDragDrop({ getTask, completeTask, startWork, patchTaskRemote, render }) {
  let dragState = null;

function makeDraggable(el, t) {
  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.check, .del, .work-btn, button, input, select, a')) return;
    setSuppressNextClick(false);
    dragState = { id: t.id, startX: e.clientX, startY: e.clientY, active: false, ghost: null };
    document.addEventListener('mousemove', onDragMove);
    document.addEventListener('mouseup', onDragEnd);
  });
}

function onDragMove(e) {
  const d = dragState;
  if (!d) return;
  if (!d.active) {
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
    d.active = true;
    setSuppressNextClick(true);
    const t = getTask(d.id);
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.textContent = (t ? t.title : '');
    document.body.appendChild(ghost);
    d.ghost = ghost;
    window.getSelection()?.removeAllRanges();
  }
  d.ghost.style.left = (e.clientX + 14) + 'px';
  d.ghost.style.top = (e.clientY + 10) + 'px';
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.drop-target');
  for (const x of document.querySelectorAll('.drop-target.drag-over')) x.classList.remove('drag-over');
  if (target && target.dataset.list && target.dataset.list !== 'diary') target.classList.add('drag-over');
  e.preventDefault();
}

function onDragEnd(e) {
  document.removeEventListener('mousemove', onDragMove);
  document.removeEventListener('mouseup', onDragEnd);
  const d = dragState;
  dragState = null;
  if (!d) return;
  if (!d.active) return; // normaler Klick
  d.ghost?.remove();
  for (const x of document.querySelectorAll('.drop-target.drag-over')) x.classList.remove('drag-over');
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.drop-target');
  const listId = target?.dataset.list;
  const t = getTask(d.id);
  if (!t || !listId || listId === 'diary' || listId === 'kanban') return;
  if (listId === 'done') {
    if (!t.done) completeTask(t);
  } else if (listId === 'working') {
    if (t.list !== 'working') startWork(t);
  } else if (t.list !== listId) {
    if (t.list === 'working') t.prevList = undefined;
    if (t.done) { t.done = false; t.completedAt = null; }
    t.list = listId;
    patchTaskRemote(t.id, { list: t.list, prevList: t.prevList || null, done: !!t.done, completedAt: t.completedAt || null });
  }
  render();
}

  return makeDraggable;
}
