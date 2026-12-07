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
import { createPreferences } from './core/prefs.js';
import { createTaskStore } from './core/task-store.js';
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
import { createDayView } from './views/day-view.js';
import { createAccountUI } from './components/account.js';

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
let currentUser = null;

const { effectiveAccent, setAccent, applyTheme, applyStaticI18n, applyUserPreferences } = createPreferences({
  getCurrentUser: () => currentUser,
  setCurrentUser: (user) => { currentUser = user; },
});

const LISTS = [
  { id: 'inbox',   name: 'INBOX',      icon: 'inbox',            color: 'inbox' },
  { id: 'working', name: 'WORKING ON', icon: 'wrench',           color: 'working' },
  { id: 'backlog', name: 'BACKLOG',    icon: 'layers',           color: 'backlog' },
  { id: 'waiting', name: 'WAITING',    icon: 'hourglass',        color: 'waiting' },
  { id: 'done',    name: 'DONE',       icon: 'circle-check',     color: 'done' },
  { id: 'kanban',  name: 'OVERVIEW',   icon: 'layout-dashboard', color: 'overview' },
  { id: 'diary',   name: 'DIARY',      icon: 'calendar-days',    color: 'diary' },
];

const taskStore = createTaskStore({
  getData: () => data,
  getView: () => view,
  LISTS,
  setOverlay: (...args) => setOverlay(...args),
  render,
});

const {
  afterTaskCreated, queueMutation, cancelMutation, flushMutations,
  patchTaskRemote, promoteDraft, discardDraft, deleteTaskRemote,
  addTask, getTask, tasksIn, doneCount, toggleWorkDay, getHours, dayHours,
  addComment, startWork, completeTask, reopenTask, subBadge, dayTasks,
  isEmptyTask, newTask,
} = taskStore;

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


/* ---------- Rendering ---------- */
function render() {
  renderSidebar();
  const main = $('#main');
  main.classList.toggle('kanban-view', view.type === 'kanban' && getOverviewMode() === 'kanban');
  if (view.type === 'list') listView(main, view.list);
  else if (view.type === 'diary') diaryView(main);
  else if (view.type === 'day') dayView(main, view.date);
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


const { renderAccountBar, showAuthGate, openAccountModal } = createAccountUI({
  getUser: () => currentUser,
  setUser: (user) => { currentUser = user; },
  render,
  applyUserPreferences,
  effectiveAccent,
  setAccent,
  loadAllData,
  flushMutations,
  setOverlay,
});


const dayView = createDayView({
  getData: () => data,
  setView: (v) => { view = v; },
  render,
  LISTS,
  dayTasks,
  dayHours,
  getHours,
  toggleWorkDay,
  addComment,
  getTask,
  openTask,
  subBadge,
  queueMutation,
  cancelMutation,
  afterTaskCreated,
  makeDraggable: (el, t) => makeDraggable(el, t),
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
