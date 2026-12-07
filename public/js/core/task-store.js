'use strict';

import { uid, todayStr } from './format.js';

export function createTaskStore({ getData, getView, LISTS, setOverlay, render }) {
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
  for (const [key, entry] of [...pendingMutations.entries()]) {
    clearTimeout(entry.timer);
    pendingMutations.delete(key);
    Promise.resolve(entry.fn({ keepalive: true })).catch(() => {});
  }
}

window.addEventListener('beforeunload', flushMutations);

function patchTaskRemote(taskId, patch, opts) {
  // Entwurf (noch ohne Titel): nur lokal ändern – Remote-Aufruf folgt mit der Erzeugung
  if (draftTask && draftTask.id === taskId) return Promise.resolve();
  return afterTaskCreated(taskId, () => window.api.patchTask(taskId, patch, opts)).catch((e) => console.error('[patchTask]', e));
}

/* Draft → echte Aufgabe: lokal vorbereitetes Task auf den Server legen */
function promoteDraft(t) {
  if (!t || !t._draft) return;
  t._draft = false;
  draftTask = null;
  getData().tasks.unshift(t);
  const p = window.api.createTask(t)
    .catch((e) => console.error('[createTask]', e))
    .finally(() => { if (pendingTaskCreates.get(t.id) === p) pendingTaskCreates.delete(t.id); });
  pendingTaskCreates.set(t.id, p);
}

/* Draft verwerfen (ohne Titel geschlossen): queued Mutations abbrechen, nichts anlegen */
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
  return afterTaskCreated(taskId, () => window.api.deleteTask(taskId)).catch((e) => console.error('[deleteTask]', e));
}

function addTask(title, list, draft = false) {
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
    prevList: list === 'working' ? 'backlog' : list,
  };
  if (draft) {
    // Entwurf: existiert nur lokal, wird erst bei Titel-Eingabe wirklich erzeugt
    t._draft = true;
    draftTask = t;
    return t;
  }
  getData().tasks.unshift(t);
  const p = window.api.createTask(t)
    .catch((e) => console.error('[createTask]', e))
    .finally(() => { if (pendingTaskCreates.get(t.id) === p) pendingTaskCreates.delete(t.id); });
  pendingTaskCreates.set(t.id, p);
  return t;
}
function getTask(id) { return draftTask && draftTask.id === id ? draftTask : getData().tasks.find((t) => t.id === id); }
function tasksIn(list) {
  if (list === 'done') return getData().tasks.filter((t) => t.list === 'done');
  return getData().tasks.filter((t) => t.list === list && !t.done);
}
function doneCount(list) { return getData().tasks.filter((t) => t.list === list && t.done).length; }

// Arbeit protokollieren: workDays = Tage, an denen an der Aufgabe gearbeitet wurde
function toggleWorkDay(t, dateStr, on) {
  t.workDays = t.workDays || [];
  const has = t.workDays.includes(dateStr);
  if (on && !has) {
    t.workDays.push(dateStr);
    afterTaskCreated(t.id, () => window.api.setWork(t.id, dateStr, getHours(t, dateStr))).catch((e) => console.error('[setWork]', e));
  }
  if (!on && has) {
    t.workDays = t.workDays.filter((d) => d !== dateStr);
    if (t.workHours) delete t.workHours[dateStr]; // Stunden mit entfernen
    cancelMutation('work:' + t.id + ':' + dateStr);
    afterTaskCreated(t.id, () => window.api.deleteWork(t.id, dateStr)).catch((e) => console.error('[deleteWork]', e));
  }
}
function getHours(t, dateStr) {
  return (t.workHours && t.workHours[dateStr]) || 0;
}
// Summe der Stunden eines Tages über alle Aufgaben
function dayHours(dateStr) {
  const taskSum = getData().tasks.reduce((sum, t) =>
    sum + ((t.workDays || []).includes(dateStr) ? getHours(t, dateStr) : 0), 0);
  const extras = (getData().days[dateStr] && getData().days[dateStr].extras) || [];
  return taskSum + extras.reduce((s, x) => s + (x.hours || 0), 0);
}


/* ---------- Kommentare ---------- */
function addComment(t, text, dateStr) {
  text = String(text || '').trim();
  if (!text) return;
  if (t._draft) promoteDraft(t); // Kommentar = klare Absicht: Aufgabe jetzt anlegen
  let createdAt = new Date().toISOString();
  if (dateStr && dateStr !== todayStr()) {
    // Im Diary rückwirkend notiert: Kommentar dem gewählten Tag zuordnen
    createdAt = dateStr + 'T' + new Date().toTimeString().slice(0, 8);
  }
  t.comments = t.comments || [];
  const co = { id: uid(), text, createdAt };
  t.comments.push(co);
  afterTaskCreated(t.id, () => window.api.addComment(t.id, co)).catch((e) => console.error('[addComment]', e));
}

function startWork(t) {
  if (t.list !== 'working') {
    t.prevList = t.list; // Herkunft merken für Arbeitsende
    t.list = 'working';
    patchTaskRemote(t.id, { list: t.list, prevList: t.prevList });
  }
  toggleWorkDay(t, todayStr(), true);
}

// Erledigen: Aufgabe wandert in die DONE-Kategorie (Herkunft wird gemerkt)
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

/* ---------- In-App-Bestätigungsdialog ---------- */
// Ersetzt window.confirm: das native Fenster klaut unter Wayland den Fokus,
// danach reagieren Felder/Tastatur nicht mehr.

function subBadge(t) {
  const subs = t.subtasks || [];
  if (!subs.length) return '';
  const done = subs.filter((s) => s.done).length;
  return `<span class="sub-badge" title="Unteraufgaben">☐ ${done}/${subs.length}</span>`;
}

function dayTasks(dateStr) {
  return {
    done: getData().tasks.filter((t) => t.completedAt && t.completedAt.startsWith(dateStr))
      .sort((a, b) => a.completedAt.localeCompare(b.completedAt)),
    worked: getData().tasks.filter((t) => (t.workDays || []).includes(dateStr)),
  };
}


/* ---------- Neue Aufgabe ---------- */
function isEmptyTask(t) {
  return !t.title.trim() && !(t.note || '').trim() && !(t.tags || []).length &&
         !t.due && !t.waitingFor && t.priority === 5 && !t.done && !(t.workDays || []).length;
}
function newTask() {
  // Neue Aufgabe dort anlegen, wo man gerade steht (Listenansicht als Default im Dropdown)
  const cur = (getView().type === 'list' && LISTS.some((l) => l.id === getView().list)) ? getView().list : 'inbox';
  const t = addTask('', cur, true); // Entwurf: ohne Titel wird nichts angelegt
  setOverlay({ id: t.id, isNew: true, sub: null });
  render();
  $('#detail-title')?.focus();
}

// Aufgabe als schwebendes Overlay öffnen (Ansicht dahinter bleibt stehen)


  return {
    afterTaskCreated, queueMutation, cancelMutation, flushMutations,
    patchTaskRemote, promoteDraft, discardDraft, deleteTaskRemote,
    addTask, getTask, tasksIn, doneCount, toggleWorkDay, getHours, dayHours,
    addComment, startWork, completeTask, reopenTask, subBadge, dayTasks,
    isEmptyTask, newTask,
  };
}
