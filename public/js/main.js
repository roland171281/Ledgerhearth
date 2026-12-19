/* myTODOs - Renderer */
import { api } from './core/api.js';
import { $, i18n, todayStr, tr } from './core/format.js';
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
import { createProjectsView, createProjectOverlay } from './views/project-view.js';
import { createListView } from './views/list-view.js';
import { createTaskOverlay } from './views/task-overlay.js';
import { createDayView } from './views/day-view.js';
import { createAccountUI } from './components/account.js';
import { createCommandPalette } from './components/command-palette.js';
import { createShortcutHelp } from './components/shortcut-help.js';
import { setSort } from './core/sort.js';

'use strict';

/* ---------- State ---------- */
let data = { tasks: [], days: {}, tags: [], projects: [] };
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
  getCurrentUser: () => currentUser,
  LISTS,
  setOverlay: (...args) => setOverlay(...args),
  render,
});

const {
  afterTaskCreated, queueMutation, cancelMutation, flushMutations,
  patchTaskRemote, promoteDraft, discardDraft, deleteTaskRemote,
  addTask, getTask, tasksIn, doneCount, toggleWorkDay, getHours, dayHours,
  addComment, startWork, completeTask, reopenTask, subBadge, dayTasks,
  isEmptyTask, newTask, projectById, projectCounts, projectBadge,
} = taskStore;

const {
  openTask, closeOverlay, renderOverlay, getOverlay, setOverlay, openTrashModal,
  addSubtaskToCurrent,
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
  else if (view.type === 'projects' || view.type === 'project') projectsView(main);
  projectOverlay.renderProjectOverlay();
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
  addComment,
  projectBadge,
  onOpenProject: (projectId) => projectOverlay.open(projectId),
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
  projectBadge,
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
  resetData: () => { data = { tasks: [], days: {}, tags: [], projects: [] }; },
  openShortcutHelp,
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
  projectBadge,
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
  loadAllData,
});

const weekView = createWeekView({
  getData: () => data,
  setView: (v) => { view = v; },
  render,
  dayTasks,
  dayHours,
  getHours,
  projectBadge,
});

const projectOverlay = createProjectOverlay({
  getData: () => data,
  getView: () => view,
  setView: (v) => { view = v; },
  render,
  LISTS,
  taskRow: (t) => taskRow(t),
  addTask,
  patchTaskRemote,
  projectById,
  projectCounts,
  loadAllData,
  openTask,
  subBadge,
  addComment,
  completeTask,
  reopenTask,
});

const projectsView = createProjectsView({
  getData: () => data,
  render,
  loadAllData,
  projectCounts,
  onOpenProject: (projectId) => projectOverlay.open(projectId),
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
  if (!data.projects) data.projects = []; // older server without projects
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

/* ---------- Keyboard shortcuts / command palette ---------- */
const palette = createCommandPalette({
  createCommand: (query) => ({
    label: tr('Neue Aufgabe: {title}', { title: query }),
    hint: tr('Im aktuellen Kontext'),
    shortcut: 'N',
    group: tr('Aktionen'),
    run: () => newTask(query),
  }),
});
const shortcutHelp = createShortcutHelp();
const shortcutHint = document.createElement('div');
shortcutHint.id = 'shortcut-hint';
shortcutHint.hidden = true;
shortcutHint.textContent = 'G …';
document.body.appendChild(shortcutHint);
let gPending = false;
let gTimer = null;

function resetViewFilters() {
  filterTags = [];
  filterLists = [];
  listSearch = '';
  filterPanelOpen = false;
  filterTagQuery = '';
}
function setMainView(next) {
  resetViewFilters();
  view = next;
  render();
}
function viewKey() {
  return view.type === 'kanban' ? 'overview' : view.list;
}
function currentSearchInput() {
  if (view.type === 'tags') return document.querySelector('#tags-search');
  if (view.type === 'list' || view.type === 'kanban') return document.querySelector('#list-search');
  return null;
}
function focusCurrentSearch() {
  const input = currentSearchInput();
  if (!input) return false;
  input.focus();
  if (typeof input.select === 'function') input.select();
  return true;
}
function isEditableFocus() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = String(el.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}
function shortcutHelpGroups() {
  return [
    {
      title: tr('Global'),
      items: [
        { keys: 'Ctrl/Cmd+K', label: tr('Befehlspalette') },
        { keys: 'N', label: tr('Neue Aufgabe') },
        { keys: '/', label: tr('Suche fokussieren') },
        { keys: '?', label: tr('Tastenkürzel') },
        { keys: 'Esc', label: tr('Schließen / eine Ebene zurück') },
      ],
    },
    {
      title: tr('Aufgaben-Dialog'),
      items: [
        { keys: 'Ctrl/Cmd+Shift+S', label: tr('Unteraufgabe hinzufügen') },
        { keys: 'Esc', label: tr('Dialog schließen') },
      ],
    },
    {
      title: tr('Navigation'),
      items: [
        { keys: 'G I', label: tr('Inbox') },
        { keys: 'G T', label: tr('Heute') },
        { keys: 'G O', label: tr('Übersicht') },
        { keys: 'G D', label: tr('Tagebuch') },
      ],
    },
  ];
}
function buildPaletteCommands() {
  const commands = [
    { label: tr('Neue Aufgabe'), hint: tr('Im aktuellen Kontext'), shortcut: 'N', group: tr('Aktionen'), run: () => newTask() },
    { label: tr('Suche fokussieren'), shortcut: '/', group: tr('Aktionen'), run: () => focusCurrentSearch() },
    { label: tr('Tastenkürzel'), shortcut: '?', group: tr('Aktionen'), run: () => openShortcutHelp() },
    { label: tr('Konto & Einstellungen'), group: tr('Aktionen'), run: () => openAccountModal() },
    { label: 'INBOX', group: tr('Ansichten'), run: () => setMainView({ type: 'list', list: 'inbox' }) },
    { label: 'WORKING ON', group: tr('Ansichten'), run: () => setMainView({ type: 'list', list: 'working' }) },
    { label: 'BACKLOG', group: tr('Ansichten'), run: () => setMainView({ type: 'list', list: 'backlog' }) },
    { label: 'WAITING', group: tr('Ansichten'), run: () => setMainView({ type: 'list', list: 'waiting' }) },
    { label: 'DONE', group: tr('Ansichten'), run: () => setMainView({ type: 'list', list: 'done' }) },
    { label: tr('Heute'), group: tr('Ansichten'), run: () => setMainView({ type: 'day', date: todayStr() }) },
    { label: tr('Woche'), group: tr('Ansichten'), run: () => setMainView({ type: 'week', date: todayStr(), mode: 'week' }) },
    { label: tr('Monat'), group: tr('Ansichten'), run: () => setMainView({ type: 'week', date: todayStr(), mode: 'month' }) },
    { label: 'OVERVIEW', group: tr('Ansichten'), run: () => setMainView({ type: 'kanban' }) },
    { label: 'TAGS', group: tr('Ansichten'), run: () => setMainView({ type: 'tags' }) },
    { label: tr('Projekte'), group: tr('Ansichten'), run: () => setMainView({ type: 'projects' }) },
  ];
  if (view.type === 'list' || view.type === 'kanban') {
    commands.push({ label: tr('Filter öffnen'), group: tr('Aktionen'), run: () => document.querySelector('#filter-btn')?.click() });
    const key = viewKey();
    commands.push(
      { label: tr('Sortierung nach Priorität'), group: tr('Aktionen'), run: () => { setSort(key, 'priority', 0); render(); } },
      { label: tr('Sortierung nach Fälligkeit'), group: tr('Aktionen'), run: () => { setSort(key, 'due', 0); render(); } },
      { label: tr('Sortierung nach Titel'), group: tr('Aktionen'), run: () => { setSort(key, 'title', 0); render(); } },
    );
  }
  for (const p of (data.projects || []).filter((x) => x.status === 'active')) {
    commands.push(
      { label: p.name, hint: tr('Projekt öffnen'), group: tr('Projekte'), run: () => projectOverlay.open(p.id) },
      { label: tr('Neue Aufgabe in {name}', { name: p.name }), hint: tr('Projekt'), group: tr('Projekte'), run: () => { projectOverlay.open(p.id); newTask('', p.id); } },
    );
  }
  const tasks = (data.tasks || []).filter((t) => !t._draft && t.title).slice(0, 40);
  for (const t of tasks) {
    commands.push({
      label: t.title,
      hint: LISTS.find((l) => l.id === t.list)?.name || t.list,
      group: tr('Aufgaben'),
      run: () => openTask(t.id),
    });
  }
  return commands;
}
function openPalette() {
  clearG();
  if (shortcutHelp.isOpen()) shortcutHelp.close();
  palette.open(buildPaletteCommands());
}
function openShortcutHelp() {
  clearG();
  if (palette.isOpen()) palette.close();
  shortcutHelp.open(shortcutHelpGroups());
}
function clearG() {
  gPending = false;
  if (gTimer) clearTimeout(gTimer);
  gTimer = null;
  shortcutHint.hidden = true;
}
function startG() {
  gPending = true;
  shortcutHint.hidden = false;
  if (gTimer) clearTimeout(gTimer);
  gTimer = setTimeout(clearG, 1000);
}
function handleG(key) {
  const target = {
    i: { type: 'list', list: 'inbox' },
    t: { type: 'day', date: todayStr() },
    o: { type: 'kanban' },
    d: { type: 'week', date: todayStr(), mode: 'week' },
  }[key];
  clearG();
  if (!target) return false;
  setMainView(target);
  return true;
}
function handleShortcutKeydown(e) {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.altKey && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    if (palette.isOpen()) palette.close();
    else openPalette();
    return;
  }
  if (shortcutHelp.isOpen() && e.key === '?') {
    e.preventDefault();
    shortcutHelp.close();
    return;
  }
  if (palette.isOpen() || shortcutHelp.isOpen()) return;
  if (mod && e.shiftKey && !e.altKey && (e.key === 's' || e.key === 'S') && getOverlay()) {
    e.preventDefault();
    addSubtaskToCurrent();
    return;
  }
  if (isEditableFocus() || mod || e.altKey) return;
  if (getOverlay() || projectOverlay.isOpen()) {
    if (e.key === '?') {
      e.preventDefault();
      openShortcutHelp();
    }
    return;
  }
  if (gPending) {
    e.preventDefault();
    handleG(e.key.toLowerCase());
    return;
  }
  if (e.key === 'n' || e.key === 'N') {
    e.preventDefault();
    newTask();
    return;
  }
  if (e.key === '/') {
    e.preventDefault();
    focusCurrentSearch();
    return;
  }
  if (e.key === '?') {
    e.preventDefault();
    openShortcutHelp();
    return;
  }
  if (e.key === 'g' || e.key === 'G') {
    e.preventDefault();
    startG();
  }
}

/* ---------- Start ---------- */
(async function init() {
  $('#new-task-btn')?.addEventListener('click', () => newTask());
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

  document.addEventListener('keydown', handleShortcutKeydown);

  // Esc closes the overlay or the filter popover
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    if (e.key !== 'Escape') return;
    if (palette.isOpen()) { palette.close(); return; }
    if (shortcutHelp.isOpen()) { shortcutHelp.close(); return; }
    const ov = getOverlay();
    if (ov) {
      if (ov.sub) { setOverlay({ ...ov, sub: null }); renderOverlay(); } else closeOverlay();
    } else if (projectOverlay.isOpen()) {
      projectOverlay.close();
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
