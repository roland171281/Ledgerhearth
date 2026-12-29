'use strict';

import { api } from './api.js';

import { $, uid, todayStr, tr } from './format.js';
import { iconSvg } from './icons.js';

export function createTaskStore({ getData, getView, getCurrentUser, LISTS, setOverlay, render }) {
  const pendingMutations = new Map(); // key -> { timer, fn }
  const pendingTaskCreates = new Map(); // taskId -> Promise
  let draftTask = null; // unbenannte Neuanlage: existiert nur lokal, bis ein Titel eingetippt wird


function afterTaskCreated(taskId, fn) {
  const pending = pendingTaskCreates.get(taskId);
  if (pending) return pending.then(fn, fn);
  return fn();
}

function queueMutation(key, fn, delay = 300) {
  const prev = pendingMutations.get(key);
  if (prev) clearTimeout(prev.timer);
  const entry = {
    fn,
    timer: setTimeout(() => {
      pendingMutations.delete(key);
      Promise.resolve(fn()).catch((e) => console.error('[Save]', e));
    }, delay),
  };
  pendingMutations.set(key, entry);
}

function cancelMutation(key) {
  const prev = pendingMutations.get(key);
  if (prev) {
    clearTimeout(prev.timer);
    pendingMutations.delete(key);
  }
}

function flushMutations() {
  const flushes = [];
  for (const [key, entry] of [...pendingMutations.entries()]) {
    clearTimeout(entry.timer);
    pendingMutations.delete(key);
    flushes.push(Promise.resolve(entry.fn({ keepalive: true })).catch((error) => {
      console.error('[Save]', error);
    }));
  }
  return Promise.all(flushes);
}

window.addEventListener('beforeunload', flushMutations);

function patchTaskRemote(taskId, patch, opts) {
  // Draft (no title yet): change locally only - the remote call follows on creation
  if (draftTask && draftTask.id === taskId) return Promise.resolve();
  return afterTaskCreated(taskId, () => api.patchTask(taskId, patch, opts)).catch((e) => console.error('[patchTask]', e));
}

/* Draft -> real task: persist the locally prepared task on the server */
function promoteDraft(t) {
  if (!t || !t._draft) return;
  t._draft = false;
  draftTask = null;
  getData().tasks.unshift(t);
  const p = api.createTask(t)
    .catch((e) => console.error('[createTask]', e))
    .finally(() => { if (pendingTaskCreates.get(t.id) === p) pendingTaskCreates.delete(t.id); });
  pendingTaskCreates.set(t.id, p);
}

/* Discard draft (closed without a title): cancel queued mutations, create nothing */
function discardDraft(t) {
  draftTask = null;
  pendingTaskCreates.delete(t.id);
  for (const key of [...pendingMutations.keys()]) {
    if (key.includes(t.id)) cancelMutation(key);
  }
}

function deleteTaskRemote(taskId) {
  const dt = getTask(taskId);
  if (dt && dt._draft) { discardDraft(dt); return Promise.resolve(); }
  cancelMutation('task-title:' + taskId);
  cancelMutation('task-wait:' + taskId);
  cancelMutation('task-note:' + taskId);
  return afterTaskCreated(taskId, () => api.deleteTask(taskId)).catch((e) => console.error('[deleteTask]', e));
}

function addTask(title, list, draft = false) {
  const me = getCurrentUser ? getCurrentUser() : null;
  const ownerName = me ? (me.display_name || me.displayName || me.username || '') : '';
  const t = {
    id: uid(),
    title,
    list,
    done: false,
    createdAt: new Date().toISOString(),
    completedAt: null,
    waitingFor: '',
    due: '',
    note: '',
    tags: [],
    priority: 5,
    projectId: newTaskProjectId(),
    prevList: list === 'working' ? 'backlog' : list,
    ownerId: me ? me.id : null,
    ownerName,
    owned: true,
    capabilities: { read: true, readComments: true, edit: true, transfer: true, move: true, detach: true, clearOwner: true, delete: true, restoreHistory: true, createComment: true, uploadAttachment: true, worklog: true },
  };
  if (draft) {
    // Draft: exists only locally and is created only once a title is entered
    t._draft = true;
    draftTask = t;
    return t;
  }
  getData().tasks.unshift(t);
  const p = api.createTask(t)
    .catch((e) => console.error('[createTask]', e))
    .finally(() => { if (pendingTaskCreates.get(t.id) === p) pendingTaskCreates.delete(t.id); });
  pendingTaskCreates.set(t.id, p);
  return t;
}
function getTask(id) { return draftTask && draftTask.id === id ? draftTask : getData().tasks.find((t) => t.id === id); }
function isOwned(t) {
  return t.owned !== false;
}
function tasksIn(list) {
  if (list === 'done') return getData().tasks.filter((t) => isOwned(t) && t.list === 'done');
  return getData().tasks.filter((t) => isOwned(t) && t.list === list && !t.done);
}
function doneCount(list) { return getData().tasks.filter((t) => isOwned(t) && t.list === list && t.done).length; }

// Log work: workDays = days on which work was done on the task
function toggleWorkDay(t, dateStr, on) {
  t.workDays = t.workDays || [];
  const has = t.workDays.includes(dateStr);
  if (on && !has) {
    t.workDays.push(dateStr);
    afterTaskCreated(t.id, () => api.setWork(t.id, dateStr, getHours(t, dateStr))).catch((e) => console.error('[setWork]', e));
  }
  if (!on && has) {
    t.workDays = t.workDays.filter((d) => d !== dateStr);
    if (t.workHours) delete t.workHours[dateStr]; // Stunden mit entfernen
    cancelMutation('work:' + t.id + ':' + dateStr);
    afterTaskCreated(t.id, () => api.deleteWork(t.id, dateStr)).catch((e) => console.error('[deleteWork]', e));
  }
}
function getHours(t, dateStr) {
  return (t.workHours && t.workHours[dateStr]) || 0;
}
// Sum of a day's hours across all tasks
function dayHours(dateStr) {
  const taskSum = getData().tasks.reduce((sum, t) =>
    sum + ((t.workDays || []).includes(dateStr) ? getHours(t, dateStr) : 0), 0);
  const extras = (getData().days[dateStr] && getData().days[dateStr].extras) || [];
  return taskSum + extras.reduce((s, x) => s + (x.hours || 0), 0);
}


/* ---------- Comments ---------- */
function addComment(t, text, dateStr) {
  text = String(text || '').trim();
  if (!text) return;
  if (t._draft) promoteDraft(t); // Kommentar = klare Absicht: Aufgabe jetzt anlegen
  let createdAt = new Date().toISOString();
  if (dateStr && dateStr !== todayStr()) {
    // Noted retrospectively in the diary: assign the comment to the selected day
    createdAt = dateStr + 'T' + new Date().toTimeString().slice(0, 8);
  }
  t.comments = t.comments || [];
  const co = { id: uid(), text, createdAt, canEdit: !!t.capabilities?.edit };
  t.comments.push(co);
  afterTaskCreated(t.id, () => api.addComment(t.id, co)).catch((e) => console.error('[addComment]', e));
}

function startWork(t) {
  if (t.list !== 'working') {
    t.prevList = t.list; // Herkunft merken für Arbeitsende
    t.list = 'working';
    patchTaskRemote(t.id, { list: t.list, prevList: t.prevList });
  }
  toggleWorkDay(t, todayStr(), true);
}

// Complete: the task moves to the DONE category (origin is remembered)
function completeTask(t) {
  if (t.list !== 'done') { t.prevList = t.list; t.list = 'done'; }
  t.done = true;
  t.completedAt = t.completedAt || new Date().toISOString();
  patchTaskRemote(t.id, { list: t.list, prevList: t.prevList || null, done: true, completedAt: t.completedAt });
}
function reopenTask(t) {
  t.done = false;
  t.completedAt = null;
  t.list = (t.prevList && t.prevList !== 'done') ? t.prevList : 'backlog';
  t.prevList = undefined;
  patchTaskRemote(t.id, { list: t.list, prevList: null, done: false, completedAt: null });
}

/* ---------- In-app confirmation dialog ---------- */
// Replaces window.confirm: the native window steals focus under Wayland,
// after which fields/keyboard stop responding.

/* ---------- Projects (flat parent grouping above tasks) ---------- */
function projectById(projectId) {
  if (!projectId) return null;
  return (getData().projects || []).find((p) => p.id === projectId) || null;
}
function isTaskDone(t) {
  return !!t.done || t.list === 'done';
}
// Derived counts (mirror the server's definition): open = not done.
// Trashed tasks are absent from data.tasks and never counted; subtasks are
// separate objects and likewise excluded.
function projectCounts(projectId) {
  let open = 0;
  let done = 0;
  for (const t of getData().tasks) {
    if (t.projectId !== projectId) continue;
    if (isTaskDone(t)) done++; else open++;
  }
  return { open, done, total: open + done };
}
function escHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
// Folder icon + name chip for a task's project. Compact = folder icon only
// (day/week views). The project color stays in the project list/header; a
// colored dot in every task row was too noisy and looked like a status.
function projectBadge(t, compact = false) {
  const p = projectById(t.projectId);
  if (!p) return '';
  const finished = p.status !== 'active';
  const statusHint = p.status === 'completed' ? tr('Projekt abgeschlossen')
    : p.status === 'archived' ? tr('Projekt archiviert') : tr('Projekt');
  const title = `${statusHint}: ${escHtml(p.name)}`;
  const icon = iconSvg('folder', compact ? 'project-mini-icon' : 'project-chip-icon');
  if (compact) {
    return `<span class="project-dot-chip${finished ? ' is-inactive' : ''}" data-project="${escHtml(p.id)}" title="${title}">${icon}</span>`;
  }
  return `<span class="project-chip${finished ? ' is-inactive' : ''}" data-project="${escHtml(p.id)}" title="${title}">${icon}${escHtml(p.name)}</span>`;
}

// New task created from a project page belongs to that project.
function newTaskProjectId() {
  const v = getView();
  return v && v.type === 'project' ? (v.projectId || null) : null;
}

function subBadge(t) {
  const subs = t.subtasks || [];
  if (!subs.length) return '';
  const done = subs.filter((s) => s.done).length;
  const allDone = done === subs.length;
  const icon = allDone ? 'check' : 'list-checks';
  const title = tr('Unteraufgaben ({done}/{total})', { done, total: subs.length });
  return `<span class="sub-badge${allDone ? ' is-done' : ''}" title="${title}">${iconSvg(icon, 'icon-subs')}${done}/${subs.length}</span>`;
}

function dayTasks(dateStr) {
  return {
    done: getData().tasks.filter((t) => isOwned(t) && t.completedAt && t.completedAt.startsWith(dateStr))
      .sort((a, b) => a.completedAt.localeCompare(b.completedAt)),
    // Time booked on a project task is an explicit exception to the personal list filter.
    worked: getData().tasks.filter((t) => (t.workDays || []).includes(dateStr)),
  };
}


/* ---------- New task ---------- */
function isEmptyTask(t) {
  return !t.title.trim() && !(t.note || '').trim() && !(t.tags || []).length &&
         !t.due && !t.waitingFor && t.priority === 5 && !t.done && !(t.workDays || []).length;
}
function newTask(initialTitle = '', projectId = null) {
  // Create a new task where the user currently is (list view as the default in the dropdown)
  const cur = (getView().type === 'list' && LISTS.some((l) => l.id === getView().list)) ? getView().list : 'inbox';
  const title = String(initialTitle || '').trim();
  const t = addTask(title, cur, !title); // empty title stays a draft until the user types (projectId follows the current view)
  if (projectId) t.projectId = projectId;
  setOverlay({ id: t.id, isNew: true, sub: null });
  render();
  $('#detail-title')?.focus();
}

// Open the task as a floating overlay (the view behind it stays in place)


  return {
    afterTaskCreated, queueMutation, cancelMutation, flushMutations,
    patchTaskRemote, promoteDraft, discardDraft, deleteTaskRemote,
    addTask, getTask, tasksIn, doneCount, toggleWorkDay, getHours, dayHours,
    addComment, startWork, completeTask, reopenTask, subBadge, dayTasks,
    isEmptyTask, newTask, projectById, projectCounts, projectBadge, isTaskDone,
  };
}
