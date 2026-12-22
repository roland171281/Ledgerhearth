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
import { createAppData } from './app/data.js';
import { createShortcuts } from './app/shortcuts.js';
import { initApp } from './app/init.js';
import { LISTS } from './app/constants.js';
import { createFilterState } from './app/filter-state.js';
import { renderOverlayStack } from './core/overlay-stack.js';

'use strict';

/* ---------- State ---------- */
let data = { tasks: [], days: {}, tags: [], projects: [] };
let view = { type: 'day', date: todayStr() }; // HEUTE is the default landing view
let filterTags = [];
let filterPanelOpen = false;      // Tag-Filter-Popover offen?
let filterTagQuery = '';          // Suchtext im Tag-Popover
let refocusFilterSearch = false;  // nach dem Re-Render Fokus ins Popover legen
const filterState = createFilterState({
  get tags() { return filterTags; }, set tags(v) { filterTags = v; },
  get search() { return listSearch; }, set search(v) { listSearch = v; },
  get lists() { return filterLists; }, set lists(v) { filterLists = v; },
  get panelOpen() { return filterPanelOpen; }, set panelOpen(v) { filterPanelOpen = v; },
  get tagQuery() { return filterTagQuery; }, set tagQuery(v) { filterTagQuery = v; },
  get refocus() { return refocusFilterSearch; }, set refocus(v) { refocusFilterSearch = v; },
});
let currentUser = null;
const { effectiveAccent, setAccent, applyTheme, applyFontSize, setFontSize, applyStaticI18n, applyUserPreferences } = createPreferences({
  getCurrentUser: () => currentUser,
  setCurrentUser: (user) => { currentUser = user; },
});
const appData = createAppData({
  get data() { return data; }, set data(v) { data = v; },
  api, $,
});
const { matchesSearch, registerTags, allTagCounts, loadVersionLine, loadAllData } = appData;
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
  renderOverlayStack();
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

let shortcuts;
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
  openShortcutHelp: (...args) => shortcuts?.openShortcutHelp?.(...args),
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
  reopenTask, openContentSearch: (projectId) => shortcuts?.openPalette({ projectId }),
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

const shortcutsResult = createShortcuts({
  get data() { return data; }, get view() { return view; }, set view(v) { view = v; },
  get filterTags() { return filterTags; }, set filterTags(v) { filterTags = v; },
  get filterLists() { return filterLists; }, set filterLists(v) { filterLists = v; },
  get listSearch() { return listSearch; }, set listSearch(v) { listSearch = v; },
  get filterPanelOpen() { return filterPanelOpen; }, set filterPanelOpen(v) { filterPanelOpen = v; },
  get filterTagQuery() { return filterTagQuery; }, set filterTagQuery(v) { filterTagQuery = v; },
  api, tr, todayStr, newTask, openTask, openAccountModal, render,
  projectOverlay, getOverlay, setOverlay, renderOverlay, closeOverlay, addSubtaskToCurrent,
});
shortcuts = shortcutsResult;
const { palette, shortcutHelp, handleShortcutKeydown } = shortcutsResult;


initApp({
  api, $, i18n, newTask, applyStaticI18n, renderAccountBar, render,
  applyTheme, applyFontSize, loadVersionLine, handleShortcutKeydown,
  palette, shortcutHelp, getOverlay, setOverlay, renderOverlay, closeOverlay,
  projectOverlay, showPasswordChangeGate, applyUserPreferences, showAuthGate,
  loadAllData, openShortcutHelp: (...args) => shortcuts?.openShortcutHelp?.(...args),
  get filterPanelOpen() { return filterPanelOpen; }, set filterPanelOpen(v) { filterPanelOpen = v; },
  get currentUser() { return currentUser; }, set currentUser(v) { currentUser = v; },
});
