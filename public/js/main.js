/* myTODOs - Renderer */
import { api } from './core/api.js';
import { $, i18n, todayStr } from './core/format.js';
import { createPreferences } from './core/prefs.js';
import { createTaskStore } from './core/task-store.js';
import { KANBAN_COLS } from './core/sort.js';
import { createSidebar } from './components/sidebar.js';
import { createTagEditor } from './components/tag-editor.js';
import { createFilterBar } from './components/filter-bar.js';
import { createOverviewView, getOverviewMode } from './views/overview-view.js';
import { createDragDrop } from './components/drag-drop.js';
import { createTaskRow } from './components/task-row.js';
import { createWeekView } from './views/week-view.js';
import { createTagsView } from './views/tags-view.js';
import { createListView } from './views/list-view.js';
import { createTaskOverlay } from './views/task-overlay.js';
import { createDayView } from './views/day-view.js';
import { createAccountUI } from './components/account.js';

'use strict';

/* ---------- State ---------- */
let data = { tasks: [], days: {} };
let view = { type: 'day', date: todayStr() }; // HEUTE is the default landing view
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
let currentUser = null;

const { effectiveAccent, setAccent, applyTheme, applyFontSize, setFontSize, applyStaticI18n, applyUserPreferences } = createPreferences({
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
  main.classList.toggle('month-view', view.type === 'week' && view.mode === 'month');
  if (view.type === 'list') listView(main, view.list);
  else if (view.type === 'day') dayView(main, view.date);
  else if (view.type === 'week') weekView(main, view.date, view.mode || 'week');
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

const { renderAccountBar, showAuthGate, showPasswordChangeGate, openAccountModal } = createAccountUI({
  getUser: () => currentUser,
  setUser: (user) => { currentUser = user; },
  render,
  applyUserPreferences,
  applyTheme,
  setFontSize,
  effectiveAccent,
  setAccent,
  loadAllData,
  flushMutations,
  setOverlay,
  resetData: () => { data = { tasks: [], days: {}, tags: [] }; },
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

const weekView = createWeekView({
  getData: () => data,
  setView: (v) => { view = v; },
  render,
  dayTasks,
  dayHours,
  getHours,
});

let listSearch = ''; // Textfilter für Listenansichten (case-insensitiv)
let filterLists = []; // Kategorie-Filter (nur OVERVIEW): ausgewählte Listen-IDs

function matchesSearch(t, q) {
  const noteText = (t.note || '').replace(/<[^>]*>/g, ' ').toLowerCase();
  return (t.title || '').toLowerCase().includes(q) ||
    (t.tags || []).some((g) => g.toLowerCase().includes(q)) ||
    (t.waitingFor || '').toLowerCase().includes(q) ||
    noteText.includes(q);
}

/* ----- Tag management ----- */
// Tag registry: known tags persist even when no task uses them anymore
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

async function loadVersionLine() {
  try {
    const info = await api.getVersion();
    const line = $('#version-line');
    if (line) {
      const dbLabel = info.database === 'pg' ? 'PostgreSQL' : 'PGlite';
      line.textContent = `myTODOs v${info.appVersion} · ${dbLabel}`;
    }
  } catch {
    // The footer is decorative; a failed version request must not block the app.
  }
}

async function loadAllData() {
  data = JSON.parse(await api.load());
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
  // Windows: title bar hidden -> add a real drag strip at the top edge
  if (/Windows/.test(navigator.userAgent)) {
    document.body.classList.add('win');
    const strip = document.createElement('div');
    strip.id = 'drag-strip';
    document.body.appendChild(strip);
  }

  i18n.onChange(() => { applyStaticI18n(); renderAccountBar(); render(); });
  applyTheme(localStorage.getItem('theme') || 'light', { sync: false });
  applyFontSize(localStorage.getItem('font_size') || 'normal', { sync: false });
  applyStaticI18n();
  loadVersionLine();
  $('#theme-btn').onclick = () => applyTheme(document.body.classList.contains('dark') ? 'light' : 'dark');

  // Esc closes the overlay or the filter popover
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

  // Clicking outside closes the filter popover and the "More" sort menu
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

  // Check session / login
  const sess = await api.getSession();
  if (sess.authenticated) {
    currentUser = sess.user;
    applyUserPreferences(currentUser);
    if (currentUser.must_change_password) {
      render();
      currentUser = await showPasswordChangeGate(currentUser);
    }
  } else {
    render();
    await showAuthGate(!!sess.needsSetup);
  }

  renderAccountBar();
  await loadAllData();
  api.connectEvents();

  let authPromptOpen = false;
  window.addEventListener('mytodos:auth-required', async () => {
    if (authPromptOpen) return;
    authPromptOpen = true;
    api.disconnectEvents();
    currentUser = null;
    renderAccountBar();
    await showAuthGate(false);
    authPromptOpen = false;
    renderAccountBar();
    await loadAllData();
    api.connectEvents();
    render();
  });

  // Apply external changes (MCP server, another browser window) live
  api.onDataChanged(async () => {
    await loadAllData();
    render();
  });

  render();
})();
