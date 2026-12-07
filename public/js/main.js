/* myTODOs – Renderer */
import { api } from './core/api.js';
import { iconSvg } from './core/icons.js';
import {
  $, i18n, tr, trn, uid, todayStr, localDateStr,
  fmtDate, fmtDateShort, fmtTime, fmtHours, prioClass, escapeHtml,
} from './core/format.js';
import { buildTextDiffEl } from './core/history-diff.js';
import { isoWeek } from './core/dates.js';
import { collapsedDayCards } from './core/state.js';
import { sortTasks, setSort, buildSortPills, KANBAN_COLS } from './core/sort.js';
import { buildEditor } from './components/rich-editor.js';
import { askConfirm } from './components/modals.js';
import { createSidebar } from './components/sidebar.js';
import { createTagEditor } from './components/tag-editor.js';
import { createFilterBar } from './components/filter-bar.js';
import { hideKtTip } from './components/tooltip.js';
import { createOverviewView, getOverviewMode } from './views/overview-view.js';
import { createDragDrop } from './components/drag-drop.js';
import { createTaskRow } from './components/task-row.js';
import { consumeSuppressClick, setSuppressNextClick } from './components/drag-state.js';
import { createDiaryView } from './views/diary-view.js';
import { createWeekView } from './views/week-view.js';
import { createTagsView } from './views/tags-view.js';
import { createListView } from './views/list-view.js';
import { createTaskOverlay } from './views/task-overlay.js';

// Compatibility while remaining code still reads window.api.
window.api = api;
'use strict';

/* ---------- State ---------- */
let data = { tasks: [], days: {} };
let view = { type: 'list', list: 'inbox' };
let filterTags = [];
let filterPanelOpen = false;      // Tag-Filter-Popover offen?
let filterTagQuery = '';          // Suchtext im Tag-Popover
let refocusFilterSearch = false;  // nach dem Re-Render Fokus ins Popover legen

const filterState = {
  get tags() { return filterTags; }, set tags(v) { filterTags = v; },
  get search() { return listSearch; }, set search(v) { listSearch = v; },
  get lists() { return filterLists; }, set lists(v) { filterLists = v; },
  get panelOpen() { return filterPanelOpen; }, set panelOpen(v) { filterPanelOpen = v; },
  get tagQuery() { return filterTagQuery; }, set tagQuery(v) { filterTagQuery = v; },
  get refocus() { return refocusFilterSearch; }, set refocus(v) { refocusFilterSearch = v; },
};
let diaryOpen = localStorage.getItem('diaryOpen') !== '0';
let pickerOutsideHandler = null; // Klick außerhalb schließt den Add-Picker
let currentUser = null;
const pendingMutations = new Map(); // key -> { timer, fn }
const pendingTaskCreates = new Map(); // taskId -> Promise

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
  data.tasks.unshift(t);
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

const LISTS = [
  { id: 'inbox',   name: 'INBOX',      icon: 'inbox',            color: 'inbox' },
  { id: 'working', name: 'WORKING ON', icon: 'wrench',           color: 'working' },
  { id: 'backlog', name: 'BACKLOG',    icon: 'layers',           color: 'backlog' },
  { id: 'waiting', name: 'WAITING',    icon: 'hourglass',        color: 'waiting' },
  { id: 'done',    name: 'DONE',       icon: 'circle-check',     color: 'done' },
  { id: 'kanban',  name: 'OVERVIEW',   icon: 'layout-dashboard', color: 'overview' },
  { id: 'diary',   name: 'DIARY',      icon: 'calendar-days',    color: 'diary' },
];

const {
  openTask, closeOverlay, renderOverlay, getOverlay, setOverlay, openTrashModal,
} = createTaskOverlay({
  getData: () => data,
  LISTS,
  allTagCounts,
  tagEditor: (...args) => tagEditor(...args),
  getTask,
  isEmptyTask,
  afterTaskCreated,
  queueMutation,
  cancelMutation,
  flushMutations,
  patchTaskRemote,
  deleteTaskRemote,
  promoteDraft,
  discardDraft,
  render,
  loadAllData,
  addComment,
  reopenTask,
  completeTask,
});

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
  data.tasks.unshift(t);
  const p = window.api.createTask(t)
    .catch((e) => console.error('[createTask]', e))
    .finally(() => { if (pendingTaskCreates.get(t.id) === p) pendingTaskCreates.delete(t.id); });
  pendingTaskCreates.set(t.id, p);
  return t;
}
function getTask(id) { return draftTask && draftTask.id === id ? draftTask : data.tasks.find((t) => t.id === id); }
function tasksIn(list) {
  if (list === 'done') return data.tasks.filter((t) => t.list === 'done');
  return data.tasks.filter((t) => t.list === list && !t.done);
}
function doneCount(list) { return data.tasks.filter((t) => t.list === list && t.done).length; }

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
  const taskSum = data.tasks.reduce((sum, t) =>
    sum + ((t.workDays || []).includes(dateStr) ? getHours(t, dateStr) : 0), 0);
  const extras = (data.days[dateStr] && data.days[dateStr].extras) || [];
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
    done: data.tasks.filter((t) => t.completedAt && t.completedAt.startsWith(dateStr))
      .sort((a, b) => a.completedAt.localeCompare(b.completedAt)),
    worked: data.tasks.filter((t) => (t.workDays || []).includes(dateStr)),
  };
}


/* ---------- Neue Aufgabe ---------- */
function isEmptyTask(t) {
  return !t.title.trim() && !(t.note || '').trim() && !(t.tags || []).length &&
         !t.due && !t.waitingFor && t.priority === 5 && !t.done && !(t.workDays || []).length;
}
function newTask() {
  // Neue Aufgabe dort anlegen, wo man gerade steht (Listenansicht als Default im Dropdown)
  const cur = (view.type === 'list' && LISTS.some((l) => l.id === view.list)) ? view.list : 'inbox';
  const t = addTask('', cur, true); // Entwurf: ohne Titel wird nichts angelegt
  setOverlay({ id: t.id, isNew: true, sub: null });
  render();
  $('#detail-title')?.focus();
}

// Aufgabe als schwebendes Overlay öffnen (Ansicht dahinter bleibt stehen)
let draftTask = null; // unbenannte Neuanlage: existiert nur lokal, bis ein Titel eingetippt wird

/* ---------- Rendering ---------- */
function render() {
  renderSidebar();
  const main = $('#main');
  main.classList.toggle('kanban-view', view.type === 'kanban' && getOverviewMode() === 'kanban');
  if (view.type === 'list') listView(main, view.list);
  else if (view.type === 'diary') diaryView(main);
  else if (view.type === 'day') renderDay(main, view.date);
  else if (view.type === 'week') weekView(main, view.date);
  else if (view.type === 'kanban') overviewView(main);
  else if (view.type === 'tags') tagsView(main);
  renderOverlay();
}

const taskRow = createTaskRow({
  getView: () => view,
  getOverviewMode,
  getData: () => data,
  getFilterTags: () => filterTags,
  setFilterTags: (v) => { filterTags = v; },
  LISTS,
  render,
  openTask,
  completeTask,
  reopenTask,
  startWork,
  deleteTaskRemote,
  makeDraggable: (el, t) => makeDraggable(el, t),
  subBadge,
});

const makeDraggable = createDragDrop({ getTask, completeTask, startWork, patchTaskRemote, render });

const renderFilterBar = createFilterBar({ state: filterState, LISTS, KANBAN_COLS, render });

const overviewView = createOverviewView({
  LISTS,
  KANBAN_COLS,
  tasksIn,
  matchesSearch,
  taskRow,
  render,
  renderFilterBar,
  makeDraggable: (el, t) => makeDraggable(el, t),
  openTask,
  subBadge,
  getFilterTags: () => filterTags,
  setFilterTags: (v) => { filterTags = v; },
  getFilterLists: () => filterLists,
  setFilterLists: (v) => { filterLists = v; },
  getListSearch: () => listSearch,
  setListSearch: (v) => { listSearch = v; },
});

const tagEditor = createTagEditor({
  allTagCounts,
  registerTags,
  patchTaskRemote,
});

const renderSidebar = createSidebar({
  getData: () => data,
  getView: () => view,
  setView: (v) => { view = v; },
  render,
  tasksIn,
  dayTasks,
  dayHours,
  allTagCounts,
  LISTS,
  resetFilters: () => { filterTags = []; filterLists = []; listSearch = ''; filterPanelOpen = false; filterTagQuery = ''; },
});

const listView = createListView({
  state: filterState,
  LISTS,
  tasksIn,
  matchesSearch,
  addTask,
  taskRow,
  render,
  renderFilterBar,
  openTrashModal,
});

const tagsView = createTagsView({
  getData: () => data,
  getFilterTags: () => filterTags,
  setFilterTags: (v) => { filterTags = v; },
  render,
  openTask,
  allTagCounts,
  LISTS,
});

const diaryView = createDiaryView({
  getData: () => data,
  setView: (v) => { view = v; },
  render,
  dayTasks,
  dayHours,
});

const weekView = createWeekView({
  getData: () => data,
  setView: (v) => { view = v; },
  render,
  dayTasks,
  dayHours,
  getHours,
});

/* ----- Overlay: schwebendes Aufgaben-Fenster ----- */
// Persistentes Overlay: Gerüst wird einmal gebaut, Wechsel zwischen
// Hauptinhalt und Unteraufgaben tauschen nur den Inhalt (kein Flackern).

function byPriority(a, b) {
  return (a.priority || 5) - (b.priority || 5) || a.createdAt.localeCompare(b.createdAt);
}

/* ----- Manuelles Drag&Drop (mausbasiert, robust unter Wayland/X11) ----- */

/* ----- Sortierung (pro Ansicht, in localStorage gespeichert) ----- */

/* ----- Listenansicht ----- */


let listSearch = ''; // Textfilter für Listenansichten (case-insensitiv)
let filterLists = []; // Kategorie-Filter (nur OVERVIEW): ausgewählte Listen-IDs



function matchesSearch(t, q) {
  const noteText = (t.note || '').replace(/<[^>]*>/g, ' ').toLowerCase();
  return (t.title || '').toLowerCase().includes(q) ||
    (t.tags || []).some((g) => g.toLowerCase().includes(q)) ||
    (t.waitingFor || '').toLowerCase().includes(q) ||
    noteText.includes(q);
}



/* Tag-Filter: aktive Chips bleiben sichtbar, alle Tags im Popover (mit Suche + Zähler).
   Mit listCounts (OVERVIEW) kommt zusätzlich ein Kategorie-Abschnitt hinzu. */


/* ----- Tag-Verwaltung ----- */
// Tag-Registry: bekannte Tags bleiben bestehen, auch wenn kein Task sie mehr verwendet
function registerTags(tags) {
  for (const g of tags || []) {
    if (!g) continue;
    if (!data.tags.some((x) => x.toLowerCase() === g.toLowerCase())) data.tags.push(g);
  }
}

function allTagCounts() {
  const map = new Map();
  for (const g of data.tags || []) map.set(g, 0);
  for (const t of data.tasks) {
    for (const g of t.tags || []) map.set(g, (map.get(g) || 0) + 1);
  }
  return [...map.entries()].map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}


/* ----- Diary ----- */


function renderDay(main, dateStr) {
  const { done, worked } = dayTasks(dateStr);
  const d = new Date(dateStr + 'T12:00:00');
  const prev = localDateStr(new Date(d.getTime() - 864e5));
  const next = localDateStr(new Date(d.getTime() + 864e5));

  main.innerHTML = `
    <div class="day-head">
      <button class="day-nav" id="d-prev">‹</button>
      <div>
        <h1>${new Intl.DateTimeFormat(i18n.getLocale(), { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(d)}</h1>
        <div class="subtitle">${tr('{done} erledigt · {worked} bearbeitet', { done: done.length, worked: worked.length + ((data.days[dateStr] || {}).extras || []).length })}</div>
      </div>
      <button class="day-nav" id="d-next">›</button>
      <span class="day-total" id="day-total" title="${tr('Gesamtstunden an diesem Tag (Aufgaben + Sonstiges)')}"></span>
    </div>

    <section class="day-card dc-work" data-card="work">
      <div class="day-card-head" role="button" tabindex="0">
        <span class="dc-chev" aria-hidden="true">▾</span>
        <h3>${iconSvg('wrench', 'icon-working section-icon')}${tr('AUFGABEN')}</h3>
        <span class="dc-spacer"></span>
        <span class="dc-badge" id="worked-total"></span>
        <span class="dc-count" title="${tr('Aufgaben an diesem Tag')}">${worked.length}</span>
      </div>
      <div class="day-card-body">
        <div id="sec-worked"></div>
        <div class="add-work-row">
          <div class="add-picker" id="add-picker">
            <button class="add-toggle" id="add-toggle">${tr('+ Aufgabe zu diesem Tag hinzufügen …')}</button>
            <div class="add-panel" id="add-panel" style="display:none">
              <input id="add-search" placeholder="${tr('Suchen …')}" />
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
        <span class="dc-count" id="extras-count" title="${tr('Einträge ohne Aufgabe')}">${((data.days[dateStr] || {}).extras || []).length}</span>
      </div>
      <div class="day-card-body">
        <div id="sec-extras"></div>
        <div class="add-extra-row">
          <input id="extra-input" placeholder="${tr('Was war es? z.B. SCRUM RETRO, Meeting, Support … (Enter)')}" />
          <button id="extra-add">${tr('+ Eintrag')}</button>
        </div>
      </div>
    </section>
    <section class="day-card dc-notes" data-card="notes">
      <div class="day-card-head" role="button" tabindex="0">
        <span class="dc-chev" aria-hidden="true">▾</span>
        <h3>${iconSvg('file-text', 'icon-notes section-icon')}${tr('Notizen zum Tag')}</h3>
      </div>
      <div class="day-card-body">
        <div id="day-editor"></div>
      </div>
    </section>
    <section class="day-card dc-done" data-card="done">
      <div class="day-card-head" role="button" tabindex="0">
        <span class="dc-chev" aria-hidden="true">▾</span>
        <h3>${iconSvg('circle-check', 'icon-done section-icon')}${tr('Erledigt an diesem Tag')}</h3>
        <span class="dc-spacer"></span>
        <span class="dc-count" title="${tr('Erledigte Aufgaben')}">${done.length}</span>
      </div>
      <div class="day-card-body">
        <div id="sec-done"></div>
      </div>
    </section>
  `;

  // Karten ein-/ausklappen (Zustand überlebt Re-Renders)
  for (const head of main.querySelectorAll('.day-card-head')) {
    const card = head.parentElement;
    const id = card.dataset.card;
    const apply = () => {
      const collapsed = collapsedDayCards.has(id);
      card.classList.toggle('collapsed', collapsed);
      head.setAttribute('aria-expanded', String(!collapsed));
    };
    apply();
    const toggle = () => {
      if (collapsedDayCards.has(id)) collapsedDayCards.delete(id); else collapsedDayCards.add(id);
      apply();
    };
    head.onclick = toggle;
    head.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    };
  }

  const fill = (elId, arr, isDone) => {
    const el = $(elId);
    if (!arr.length) {
      // Leer: keinen Platzhalter-Strich zeigen, damit Folgezeilen direkt unter der Überschrift stehen
      el.innerHTML = '';
      return;
    }
    for (const t of arr) {
      const row = document.createElement('div');
      row.className = 'mini-task' + (t.done ? ' done' : '');
      const stamp = isDone && t.completedAt ? `<span class="stamp">${fmtTime(t.completedAt)}</span>`
        : `<span class="stamp">in ${LISTS.find((l) => l.id === t.list)?.name || t.list}</span>`;
      const hours = isDone ? '' : `<span class="hours-wrap" title="${tr('Stunden an diesem Tag (Mausrad = ±0,5h)')}">
        <input class="hours-input" type="text" inputmode="decimal" data-id="${t.id}" data-date="${dateStr}"
               value="${fmtHours(getHours(t, dateStr)).slice(0, -1)}" /> h</span>`;
      const cCount = (t.comments || []).filter((c) => c.createdAt.startsWith(dateStr)).length;
      const cBtn = isDone ? '' : `<button class="c-btn${cCount ? ' has-comments' : ''}" title="Kommentare an diesem Tag">${iconSvg('message-square', 'icon-comments button-icon')}${cCount || ''}</button>`;
      const subsBadge = subBadge(t);
      row.innerHTML = `<span class="t"></span>${stamp}${subsBadge}${hours}${cBtn}<button class="mini-x" title="${tr('Aus diesem Tag ausblenden')}">✕</button>`;
      row.querySelector('.t').textContent = t.title;
      row.querySelector('.mini-x').onclick = (e) => {
        e.stopPropagation();
        toggleWorkDay(t, dateStr, false);
        render();
      };
      // Eingabefelder in der Zeile nicht als Drag/Klick auf die Aufgabe werten
      row.querySelector('.hours-input')?.addEventListener('mousedown', (e) => e.stopPropagation());
      row.querySelector('.hours-input')?.addEventListener('click', (e) => e.stopPropagation());
      // Kommentare des gewählten Tages inline auf- und zuklappen
      row.querySelector('.c-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const old = el.querySelector('.mini-comments[data-for="' + t.id + '"]');
        if (old) { old.remove(); return; }
        el.querySelectorAll('.mini-comments').forEach((x) => x.remove());
        const panel = document.createElement('div');
        panel.className = 'mini-comments';
        panel.dataset.for = t.id;
        panel.innerHTML = `<div class="mc-list"></div><div class="mc-input-row"><input placeholder="Kommentar … (Enter)"><button title="Hinzufügen">+</button></div>`;
        row.after(panel);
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
            item.append(txt, stamp);
            list.appendChild(item);
          }
          const btn = row.querySelector('.c-btn');
          if (btn) { btn.innerHTML = iconSvg('message-square', 'icon-comments button-icon') + (cs.length || ''); btn.classList.toggle('has-comments', !!cs.length); }
        };
        renderPanel();
        const input = panel.querySelector('input');
        input.focus();
        const add = () => {
          if (!input.value.trim()) return;
          addComment(t, input.value, dateStr);
          input.value = '';
          renderPanel();
        };
        input.onkeydown = (e2) => { if (e2.key === 'Enter') { e2.preventDefault(); add(); } };
        panel.querySelector('button').onclick = add;
        panel.addEventListener('mousedown', (e2) => e2.stopPropagation());
      });
      row.onclick = () => {
        if (consumeSuppressClick()) return;
        openTask(t.id);
      };
      makeDraggable(row, t);
      el.appendChild(row);
    }
  };
  fill('#sec-done', done, true);
  fill('#sec-worked', worked, false);



  // Zeiterfassung: Mausrad = ±0,5h, Tippen frei (auf 0,25h gerundet)
  const updateHoursTotal = () => {
    // Aufgaben-Stunden (Σ an der AUFGABEN-Karte)
    const workedSum = worked.reduce((s, t) => s + getHours(t, dateStr), 0);
    const el = $('#worked-total');
    if (el) el.textContent = workedSum > 0 ? 'Σ ' + fmtHours(workedSum) : '';
    // Gesamtstunden des Tages (Aufgaben + Sonstiges) – groß im Tageskopf
    const total = dayHours(dateStr);
    const tot = $('#day-total');
    if (tot) {
      const empty = !(total > 0);
      tot.classList.toggle('empty', empty);
      tot.innerHTML = `${empty ? '0h' : fmtHours(total)}<small>gesamt</small>`;
    }
  };
  for (const inp of document.querySelectorAll('#sec-worked .hours-input')) {
    const t = getTask(inp.dataset.id);
    if (!t) continue;
    const setHours = (v) => {
      v = Math.max(0, Math.min(24, Math.round(v * 10) / 10));
      t.workHours = t.workHours || {};
      if (v > 0) t.workHours[dateStr] = v; else delete t.workHours[dateStr];
      inp.value = fmtHours(v).slice(0, -1);
      updateHoursTotal();
      queueMutation('work:' + t.id + ':' + dateStr, (opts) =>
        afterTaskCreated(t.id, () => window.api.setWork(t.id, dateStr, v)), 150);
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
  updateHoursTotal();

  // Sonstiges (ohne Task): Titel + Stunden, tages-lokal in data.days
  const getExtras = () => (data.days[dateStr] && data.days[dateStr].extras) || [];
  const updateExtrasTotal = () => {
    const el = $('#extras-total');
    if (el) {
      const sum = getExtras().reduce((s, x) => s + (x.hours || 0), 0);
      el.textContent = sum > 0 ? 'Σ ' + fmtHours(sum) : '';
    }
    const cnt = $('#extras-count');
    if (cnt) cnt.textContent = getExtras().length;
    // Tagessumme (Σ an der AUFGABEN-Überschrift) enthält auch „Sonstiges“ – sofort mitziehen
    updateHoursTotal();
  };
  const fillExtras = () => {
    const el = $('#sec-extras');
    el.innerHTML = '';
    const extras = getExtras();
    if (!extras.length) el.innerHTML = '';
    for (const x of extras) {
      const row = document.createElement('div');
      row.className = 'mini-task extra-row';
      row.innerHTML = `<span class="t"></span>
        <span class="hours-wrap" title="${tr('Stunden (Mausrad = ±0,5h)')}">
          <input class="hours-input extra-hours" type="text" inputmode="decimal" data-xid="${x.id}"
                 value="${fmtHours(x.hours || 0).slice(0, -1)}" /> h</span>
        <button class="mini-x" title="${tr('Eintrag löschen')}">✕</button>`;
      const tEl = row.querySelector('.t');
      tEl.textContent = x.title;
      tEl.contentEditable = 'true';
      tEl.spellcheck = false;
      tEl.oninput = () => {
        x.title = tEl.textContent.trim();
        queueMutation('extra-title:' + x.id, (opts) => window.api.patchExtra(x.id, { title: x.title }, opts));
      };
      tEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); tEl.blur(); } };
      row.querySelector('.mini-x').onclick = () => {
        const dd = data.days[dateStr];
        dd.extras = (dd.extras || []).filter((z) => z.id !== x.id);
        if (!dd.extras.length) delete dd.extras;
        cancelMutation('extra-title:' + x.id);
        cancelMutation('extra-hours:' + x.id);
        window.api.deleteExtra(x.id).catch((e) => console.error('[deleteExtra]', e));
        render();
      };
      el.appendChild(row);
    }
    for (const inp of el.querySelectorAll('.extra-hours')) {
      const x = getExtras().find((z) => z.id === inp.dataset.xid);
      if (!x) continue;
      const setHours = (v) => {
        v = Math.max(0, Math.min(24, Math.round(v * 10) / 10));
        x.hours = v;
        inp.value = fmtHours(v).slice(0, -1);
        updateExtrasTotal();
        queueMutation('extra-hours:' + x.id, (opts) => window.api.patchExtra(x.id, { hours: x.hours }, opts), 150);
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
    data.days[dateStr] = data.days[dateStr] || {};
    data.days[dateStr].extras = data.days[dateStr].extras || [];
    const ex = { id: uid(), title: v, hours: 0 };
    data.days[dateStr].extras.push(ex);
    window.api.addExtra(dateStr, ex).catch((e) => console.error('[addExtra]', e));
    render();
    $('#extra-input')?.focus();
  };
  $('#extra-add').onclick = addExtra;
  $('#extra-input').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addExtra(); } };

  // Picker: Textsuche + ausklappbare Kategorien (WORKING ON zuerst, danach Trennlinie)
  const GROUP_ORDER = ['working', 'inbox', 'backlog', 'waiting', 'done'];
  const panel = $('#add-panel');
  const toggle = $('#add-toggle');
  const search = $('#add-search');
  const groupsEl = $('#add-groups');

  const renderAddGroups = (q) => {
    const ql = (q || '').trim().toLowerCase();
    const taken = new Set(worked.map((t) => t.id));
    groupsEl.innerHTML = '';
    GROUP_ORDER.forEach((gid, idx) => {
      const meta = LISTS.find((l) => l.id === gid);
      const tasks = data.tasks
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

  $('#d-prev').onclick = () => { view = { type: 'day', date: prev }; render(); };
  $('#d-next').onclick = () => { view = { type: 'day', date: next }; render(); };

  const day = data.days[dateStr] || (data.days[dateStr] = { notes: '' });
  buildEditor($('#day-editor'), () => day.notes, (html) => {
    day.notes = html;
    queueMutation('day-notes:' + dateStr, (opts) => window.api.setDayNotes(dateStr, day.notes, opts));
  });
}


/* ---------- Akzentfarbe ---------- */
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)];
}
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
function mixHex(a, b, t) { // t = Anteil von b (0..1)
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}
function hexToRgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
function effectiveAccent() {
  const v = getComputedStyle(document.body).getPropertyValue('--accent').trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : '#4a7dff';
}
// Setzt die Akzentfarbe; `base` = hex oder null (Standard des Themes).
// Wichtig: auf <body> setzen, da `body.dark` eigene --accent-Werte definiert
// und Inline-Styles dort diese Überschreiben (auf <html> würden sie verdeckt).
function applyAccent(base) {
  const html = document.documentElement;
  const body = document.body;
  for (const el of [html, body]) {
    el.style.removeProperty('--accent');
    el.style.removeProperty('--accent-dark');
    el.style.removeProperty('--accent-ring');
  }
  if (!base) return;
  const dark = body.classList.contains('dark');
  const accent = dark ? mixHex(base, '#ffffff', 0.16) : base;
  const accentDark = dark ? mixHex(base, '#000000', 0.08) : mixHex(base, '#000000', 0.22);
  body.style.setProperty('--accent', accent);
  body.style.setProperty('--accent-dark', accentDark);
  body.style.setProperty('--accent-ring', hexToRgba(accent, 0.18));
}
let prefSyncTimer = null;
function syncPreference(patch) {
  if (!currentUser) return;
  clearTimeout(prefSyncTimer);
  prefSyncTimer = setTimeout(() => {
    window.api.updatePreferences(patch)
      .then((res) => { if (res && res.user) currentUser = res.user; })
      .catch((e) => console.error('[prefs]', e));
  }, 150);
}

function setAccent(hex) {
  if (hex) localStorage.setItem('accent', hex);
  else localStorage.removeItem('accent');
  applyAccent(hex || null);
  syncPreference({ accent: hex || '' });
}

function applyTheme(dark, { persist = true, sync = true } = {}) {
  document.body.classList.toggle('dark', dark);
  const btn = $('#theme-btn');
  if (btn) {
    btn.innerHTML = `${iconSvg(dark ? 'sun' : 'moon', 'icon-theme button-icon')}${dark ? tr('Hell') : tr('Dark')}`;
    btn.title = tr('Hell/Dunkel umschalten');
  }
  if (persist) {
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* ignore */ }
  }
  // Keep the stored accent color adapted to the current theme.
  applyAccent(localStorage.getItem('accent') || null);
  if (/Windows/.test(navigator.userAgent) && window.api.setTitleBarOverlay) {
    window.api.setTitleBarOverlay({
      color: dark ? '#1a1c22' : '#f4f2ee',
      symbolColor: dark ? '#d7dade' : '#2c2f36',
      height: 34,
    }).catch(() => {});
  }
  if (sync) syncPreference({ theme: dark ? 'dark' : 'light' });
}

function applyStaticI18n() {
  const newBtn = $('#new-task-btn');
  if (newBtn) {
    newBtn.textContent = tr('Neue Aufgabe');
    newBtn.title = tr('Neue Aufgabe anlegen (direkt auf der Aufgabenseite)');
  }
  applyTheme(document.body.classList.contains('dark'), { persist: false, sync: false });
}

/** Applies server-synced user preferences after login/session bootstrap. */
function applyUserPreferences(user) {
  if (!user) return;
  if (user.locale) i18n.setLocale(user.locale);
  // Empty server values mean "no explicit choice" -> keep the local preference.
  const dark = user.theme ? user.theme === 'dark' : localStorage.getItem('theme') === 'dark';
  applyTheme(dark, { sync: false });
  if (user.accent) {
    try { localStorage.setItem('accent', user.accent); } catch { /* ignore */ }
    applyAccent(user.accent);
  } else {
    applyAccent(localStorage.getItem('accent') || null);
  }
}

/* ---------- Auth & Konto ---------- */
function renderAccountBar() {
  const bar = $('#account-bar');
  if (!bar) return;
  if (!currentUser) {
    bar.innerHTML = '';
    return;
  }
  bar.innerHTML = '';
  const name = document.createElement('span');
  name.className = 'acc-user';
  name.innerHTML = `${iconSvg('user-round', 'icon-account')}<span class="acc-user-label"></span>`;
  name.querySelector('.acc-user-label').textContent = currentUser.display_name || currentUser.username;
  name.title = '@' + currentUser.username;
  const btn = document.createElement('button');
  btn.className = 'acc-btn';
  btn.textContent = tr('Konto');
  btn.dataset.testid = 'account-btn';
  btn.onclick = openAccountModal;

  // Kleine Akzentfarbe-Auswahl direkt neben „Konto“
  const color = document.createElement('input');
  color.type = 'color';
  color.className = 'acc-color';
  color.value = localStorage.getItem('accent') || effectiveAccent();
  color.title = tr('Akzentfarbe wählen');
  color.setAttribute('aria-label', tr('Akzentfarbe'));
  color.addEventListener('input', () => setAccent(color.value));
  color.addEventListener('change', () => setAccent(color.value));

  bar.append(name, color, btn);
}

function showAuthGate(needsSetup) {
  return new Promise((resolve) => {
    document.querySelector('.auth-backdrop')?.remove();
    const bd = document.createElement('div');
    bd.className = 'auth-backdrop';
    bd.innerHTML = `
      <form class="auth-card">
        <h2>${needsSetup ? tr('Ersteinrichtung') : tr('Anmeldung')}</h2>
        <div class="auth-sub">${needsSetup
          ? tr('Ersten Benutzer für diese myTODOs-Instanz anlegen.')
          : tr('Bitte mit deinem Konto anmelden.')}</div>
        <label>${tr('Benutzername')}
          <input id="auth-user" autocomplete="username" required />
        </label>
        ${needsSetup ? `<label>${tr('Anzeigename (optional)')}<input id="auth-display" /></label>` : ''}
        <label>${tr('Passwort')}
          <input id="auth-pass" type="password" autocomplete="${needsSetup ? 'new-password' : 'current-password'}" required />
        </label>
        <div class="auth-err" id="auth-err"></div>
        <button type="submit" class="auth-submit">${needsSetup ? tr('Benutzer anlegen & starten') : tr('Anmelden')}</button>
      </form>
    `;
    document.body.appendChild(bd);
    const form = bd.querySelector('form');
    const errEl = bd.querySelector('#auth-err');
    const userInp = bd.querySelector('#auth-user');
    userInp.focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      errEl.textContent = '';
      const username = userInp.value.trim();
      const password = bd.querySelector('#auth-pass').value;
      const displayName = bd.querySelector('#auth-display')?.value.trim() || username;
      try {
        const res = needsSetup
          ? await window.api.setupFirstUser(username, password, displayName)
          : await window.api.login(username, password);
        currentUser = res.user;
        applyUserPreferences(currentUser);
        bd.remove();
        resolve(currentUser);
      } catch (err) {
        errEl.textContent = i18n.errorMessage(err) || tr('Anmeldung fehlgeschlagen');
      }
    };
  });
}

async function openAccountModal() {
  document.querySelector('.account-backdrop')?.remove();
  const bd = document.createElement('div');
  bd.className = 'confirm-backdrop account-backdrop';
  bd.innerHTML = `
    <div class="account-box">
      <div class="account-head">
        <h3>${tr('Konto & MCP-Tokens ({user})', { user: currentUser?.username || '' })}</h3>
        <button class="acc-close" title="Schließen">✕</button>
      </div>
      <div class="acc-section">
        <h4>${tr('MCP / API-Tokens')}</h4>
        <div class="acc-token-create">
          <input id="tok-label" placeholder="${tr('Label (z. B. Arbeits-Laptop)')}" />
          <button id="tok-add">${tr('Token erzeugen')}</button>
        </div>
        <div id="tok-created" class="tok-created" style="display:none"></div>
        <div id="tok-list" class="tok-list">${tr('Lade…')}</div>
      </div>
      <div class="acc-section">
        <h4>${tr('Passwort ändern')}</h4>
        <div class="acc-pw-row">
          <input id="pw-old" type="password" placeholder="${tr('Aktuelles Passwort')}" />
          <input id="pw-new" type="password" placeholder="${tr('Neues Passwort (min. 4 Zeichen)')}" />
          <button id="pw-save">${tr('Speichern')}</button>
        </div>
        <div id="pw-msg" class="acc-msg"></div>
      </div>
      <div class="acc-section">
        <h4>${tr('Sprache')}</h4>
        <select id="acc-locale" data-testid="locale-select" class="acc-locale">
          ${i18n.availableLocales().map((l) => `<option value="${l.id}"${l.id === i18n.getLocale() ? ' selected' : ''}>${l.label}</option>`).join('')}
        </select>
      </div>
      <div class="acc-actions">
        ${window.api.hasElectronBridge?.() ? `<button id="acc-server">${tr('Server-URL ändern')}</button>` : ''}
        <button id="acc-logout" class="danger">${tr('Abmelden')}</button>
      </div>
    </div>
  `;
  document.body.appendChild(bd);
  const close = () => bd.remove();
  bd.querySelector('.acc-close').onclick = close;
  bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });

  const loadTokens = async () => {
    const listEl = bd.querySelector('#tok-list');
    try {
      const { tokens } = await window.api.listTokens();
      if (!tokens.length) { listEl.innerHTML = `<div class="c-empty">${tr('Noch keine Tokens vorhanden')}</div>`; return; }
      listEl.innerHTML = '';
      for (const tok of tokens) {
        const row = document.createElement('div');
        row.className = 'tok-row';
        const info = document.createElement('span');
        info.className = 'tok-info';
        info.textContent = `${tok.label || 'Token'} · ${fmtTime(tok.createdAt)}${tok.lastUsedAt ? ` · ${tr('zuletzt')} ` + fmtTime(tok.lastUsedAt) : ''}`;
        const del = document.createElement('button');
        del.className = 'mini-x';
        del.textContent = '✕';
        del.title = tr('Token widerrufen');
        del.onclick = async () => { await window.api.deleteToken(tok.id); loadTokens(); };
        row.append(info, del);
        listEl.appendChild(row);
      }
    } catch (err) {
      listEl.textContent = i18n.errorMessage(err);
    }
  };
  loadTokens();

  bd.querySelector('#tok-add').onclick = async () => {
    const label = bd.querySelector('#tok-label').value.trim() || 'MCP';
    const created = await window.api.createToken(label);
    bd.querySelector('#tok-label').value = '';
    const box = bd.querySelector('#tok-created');
    box.style.display = '';
    box.innerHTML = '';
    const txt = document.createElement('code');
    txt.textContent = created.token;
    const cp = document.createElement('button');
    cp.textContent = tr('Kopieren');
    cp.onclick = () => { navigator.clipboard?.writeText(created.token); cp.textContent = tr('Kopiert ✓'); };
    const hint = document.createElement('div');
    hint.className = 'tok-hint';
    hint.textContent = tr('Nur jetzt sichtbar — als MYTODOS_API_TOKEN für mcp-server.js verwenden.');
    box.append(txt, cp, hint);
    loadTokens();
  };

  bd.querySelector('#pw-save').onclick = async () => {
    const msg = bd.querySelector('#pw-msg');
    msg.textContent = '';
    try {
      await window.api.changePassword(bd.querySelector('#pw-old').value, bd.querySelector('#pw-new').value);
      bd.querySelector('#pw-old').value = '';
      bd.querySelector('#pw-new').value = '';
      msg.textContent = tr('Passwort geändert ✓');
    } catch (err) {
      msg.textContent = i18n.errorMessage(err);
    }
  };

  bd.querySelector('#acc-locale').onchange = async (e) => {
    const locale = e.target.value;
    i18n.setLocale(locale);
    try {
      const res = await window.api.updatePreferences({ locale });
      if (res && res.user) currentUser = res.user;
    } catch (err) {
      console.error('[prefs]', err);
    }
    close();
    renderAccountBar();
    render();
  };

  bd.querySelector('#acc-server')?.addEventListener('click', () => {
    close();
    window.api.configureServer?.();
  });

  bd.querySelector('#acc-logout').onclick = async () => {
    flushMutations();
    await window.api.logout();
    currentUser = null;
    data = { tasks: [], days: {}, tags: [] };
    setOverlay(null);
    close();
    renderAccountBar();
    render();
    await showAuthGate(false);
    await loadAllData();
    window.api.connectEvents();
    renderAccountBar();
    render();
  };
}

async function loadAllData() {
  data = JSON.parse(await window.api.load());
  if (!data.days) data.days = {};
  if (!data.tags) data.tags = [];
  for (const t of data.tasks) registerTags(t.tags);
  for (const t of data.tasks) {
    if (t.working) {
      t.prevList = t.list === 'working' ? (t.prevList || 'backlog') : t.list;
      t.list = 'working';
      delete t.working;
    }
    if (t.done && t.list !== 'done') {
      t.prevList = t.list;
      t.list = 'done';
    }
  }
}

/* ---------- Start ---------- */
(async function init() {
  $('#new-task-btn')?.addEventListener('click', newTask);
  // Windows: Titelleiste ausgeblendet -> echte Ziehleiste am oberen Rand einfügen
  if (/Windows/.test(navigator.userAgent)) {
    document.body.classList.add('win');
    const strip = document.createElement('div');
    strip.id = 'drag-strip';
    document.body.appendChild(strip);
  }

  i18n.onChange(() => { applyStaticI18n(); renderAccountBar(); render(); });
  applyTheme(localStorage.getItem('theme') === 'dark', { sync: false });
  applyStaticI18n();
  $('#theme-btn').onclick = () => applyTheme(!document.body.classList.contains('dark'));

  // Esc schließt Overlay bzw. das Filter-Popover
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const ov = getOverlay();
    if (ov) {
      if (ov.sub) { setOverlay({ ...ov, sub: null }); renderOverlay(); } else closeOverlay();
    } else if (filterPanelOpen) {
      filterPanelOpen = false;
      const pop = document.querySelector('#filter-pop');
      const btn = document.querySelector('#filter-btn');
      if (pop) pop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  });

  // Klick außerhalb schließt Filter-Popover und „Mehr“-Sortiermenü
  document.addEventListener('click', (e) => {
    if (!document.contains(e.target)) return; // Klick aus bereits neu gerendertem DOM
    const filterWrap = document.querySelector('.filter-wrap');
    if (filterPanelOpen && filterWrap && !filterWrap.contains(e.target)) {
      filterPanelOpen = false;
      const pop = document.querySelector('#filter-pop');
      const btn = document.querySelector('#filter-btn');
      if (pop) pop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    for (const menu of document.querySelectorAll('.pill-menu')) {
      if (menu.hidden) continue;
      const wrap = menu.parentElement;
      if (wrap && !wrap.contains(e.target)) {
        menu.hidden = true;
        wrap.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', 'false');
      }
    }
  });

  // Session prüfen / Login
  const sess = await window.api.getSession();
  if (sess.authenticated) {
    currentUser = sess.user;
    applyUserPreferences(currentUser);
  } else {
    render();
    await showAuthGate(!!sess.needsSetup);
  }

  renderAccountBar();
  await loadAllData();
  window.api.connectEvents();

  let authPromptOpen = false;
  window.addEventListener('mytodos:auth-required', async () => {
    if (authPromptOpen) return;
    authPromptOpen = true;
    window.api.disconnectEvents();
    currentUser = null;
    renderAccountBar();
    await showAuthGate(false);
    authPromptOpen = false;
    renderAccountBar();
    await loadAllData();
    window.api.connectEvents();
    render();
  });

  // Externe Änderungen (MCP-Server, anderes Browserfenster) live übernehmen
  window.api.onDataChanged(async () => {
    await loadAllData();
    render();
  });

  render();
})();
