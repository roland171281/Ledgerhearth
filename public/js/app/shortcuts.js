'use strict';

/**
 * Keyboard shortcuts, command palette and shortcut help wiring.
 */

import { createCommandPalette } from '../components/command-palette.js';
import { createShortcutHelp } from '../components/shortcut-help.js';
import { hasOverlayStack } from '../core/overlay-stack.js';

/** Creates shortcut handlers bound to app state and actions. */
export function createShortcuts(__ctx) {
  /* ---------- Keyboard shortcuts / command palette ---------- */
  const palette = createCommandPalette({
    createCommand: (query) => ({
      label: __ctx.tr('Neue Aufgabe: {title}', { title: query }),
      hint: __ctx.tr('Im aktuellen Kontext'),
      shortcut: 'N',
      group: __ctx.tr('Aktionen'),
      run: () => __ctx.newTask(query),
    }),
    onSearch: async ({ query, types, projectId, signal }) => {
      const { results, counts } = await __ctx.api.searchContent({
        q: query,
        types,
        projectId,
        limit: 12,
        signal,
      });
      const items = results.map((result) => ({
        label: result.title || __ctx.tr('(ohne Titel)'),
        hint: result.projectName,
        description: result.snippet,
        group: searchTypeLabel(result.type),
        category: result.type,
        run: () => openSearchResult(result),
      }));
      return { items, counts };
    },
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
    __ctx.filterTags = [];
    __ctx.filterLists = [];
    __ctx.listSearch = '';
    __ctx.filterPanelOpen = false;
    __ctx.filterTagQuery = '';
  }
  function setMainView(next) {
    resetViewFilters();
    __ctx.view = next;
    __ctx.render();
  }
  function currentSearchInput() {
    if (__ctx.view.type === 'tags') return document.querySelector('#tags-search');
    if (__ctx.view.type === 'list' || __ctx.view.type === 'kanban') return document.querySelector('#list-search');
    return null;
  }
  function focusCurrentSearch() {
    const input = currentSearchInput();
    if (!input) return false;
    input.focus();
    if (typeof input.select === 'function') input.select();
    return true;
  }
  function searchTypeLabel(type) {
    const labels = {
      task: 'Aufgabe', comment: 'Kommentar', day_note: 'Tagesnotiz',
      project: 'Projekt', project_page: 'Projektseite', project_comment: 'Projektkommentar',
    };
    return __ctx.tr(labels[type] || 'Inhalt');
  }
  function openSearchResult(result) {
    if (result.type === 'task' || result.type === 'comment') {
      __ctx.openTask(result.taskId || result.id);
      if (result.type === 'comment') focusComment('#ov-comments', result.id);
      return;
    }
    if (result.type === 'day_note') {
      setMainView({ type: 'day', date: result.workDate });
      return;
    }
    const projectId = result.type === 'project' ? result.id : result.projectId;
    if (!projectId) return;
    __ctx.projectOverlay.open(projectId);
    if (result.type === 'project_page') __ctx.projectOverlay.selectPage(result.id);
    if (result.type === 'project_comment') focusComment('[data-el="comments"]', result.id);
  }
  function focusComment(selector, commentId) {
    requestAnimationFrame(() => {
      const section = document.querySelector(selector);
      const target = [...(section?.querySelectorAll('[data-comment-id]') || [])]
        .find((item) => item.dataset.commentId === commentId);
      if (!section || !target) return;
      section.classList.remove('collapsed');
      target.classList.add('search-result-comment');
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setTimeout(() => target.classList.remove('search-result-comment'), 2200);
    });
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
        title: __ctx.tr('Global'),
        items: [
          { keys: 'Ctrl/Cmd+K', label: __ctx.tr('Befehlspalette') },
          { keys: 'N', label: __ctx.tr('Neue Aufgabe') },
          { keys: '/', label: __ctx.tr('Suche fokussieren') },
          { keys: '?', label: __ctx.tr('Tastenkürzel') },
          { keys: 'Esc', label: __ctx.tr('Schließen / eine Ebene zurück') },
        ],
      },
      {
        title: __ctx.tr('Aufgaben-Dialog'),
        items: [
          { keys: 'Ctrl/Cmd+Shift+S', label: __ctx.tr('Unteraufgabe hinzufügen') },
          { keys: 'Esc', label: __ctx.tr('Dialog schließen') },
        ],
      },
      {
        title: __ctx.tr('Navigation'),
        items: [
          { keys: 'G I', label: __ctx.tr('Inbox') },
          { keys: 'G T', label: __ctx.tr('Heute') },
          { keys: 'G O', label: __ctx.tr('Übersicht') },
          { keys: 'G D', label: __ctx.tr('Tagebuch') },
        ],
      },
    ];
  }
  function buildPaletteCommands() {
    const commands = [
      { label: __ctx.tr('Neue Aufgabe'), hint: __ctx.tr('Im aktuellen Kontext'), shortcut: 'N', group: __ctx.tr('Aktionen'), run: () => __ctx.newTask() },
      { label: __ctx.tr('Tastenkürzel'), shortcut: '?', group: __ctx.tr('Aktionen'), run: () => openShortcutHelp() },
      { label: __ctx.tr('Konto & Einstellungen'), group: __ctx.tr('Aktionen'), run: () => __ctx.openAccountModal() },
      { label: 'INBOX', group: __ctx.tr('Ansichten'), run: () => setMainView({ type: 'list', list: 'inbox' }) },
      { label: 'WORKING ON', group: __ctx.tr('Ansichten'), run: () => setMainView({ type: 'list', list: 'working' }) },
      { label: 'BACKLOG', group: __ctx.tr('Ansichten'), run: () => setMainView({ type: 'list', list: 'backlog' }) },
      { label: 'WAITING', group: __ctx.tr('Ansichten'), run: () => setMainView({ type: 'list', list: 'waiting' }) },
      { label: 'DONE', group: __ctx.tr('Ansichten'), run: () => setMainView({ type: 'list', list: 'done' }) },
      { label: __ctx.tr('Heute'), group: __ctx.tr('Ansichten'), run: () => setMainView({ type: 'day', date: __ctx.todayStr() }) },
      { label: __ctx.tr('Woche'), group: __ctx.tr('Ansichten'), run: () => setMainView({ type: 'week', date: __ctx.todayStr(), mode: 'week' }) },
      { label: __ctx.tr('Monat'), group: __ctx.tr('Ansichten'), run: () => setMainView({ type: 'week', date: __ctx.todayStr(), mode: 'month' }) },
      { label: 'OVERVIEW', group: __ctx.tr('Ansichten'), run: () => setMainView({ type: 'kanban' }) },
      { label: 'TAGS', group: __ctx.tr('Ansichten'), run: () => setMainView({ type: 'tags' }) },
      { label: __ctx.tr('Projekte'), group: __ctx.tr('Ansichten'), run: () => setMainView({ type: 'projects' }) },
    ];
    return commands;
  }
  function openPalette(options = {}) {
    clearG();
    if (shortcutHelp.isOpen()) shortcutHelp.close();
    const project = (__ctx.data.projects || []).find((item) => item.id === options.projectId);
    palette.open(buildPaletteCommands(), {
      mode: options.mode,
      projectId: options.projectId || null,
      projectName: project?.name || '',
      projectLocked: options.projectLocked,
    });
  }
  document.querySelector('#global-search-btn')?.addEventListener('click', () => openPalette({ mode: 'search' }));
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
      t: { type: 'day', date: __ctx.todayStr() },
      o: { type: 'kanban' },
      d: { type: 'week', date: __ctx.todayStr(), mode: 'week' },
    }[key];
    clearG();
    if (!target) return false;
    setMainView(target);
    return true;
  }
  function handleShortcutKeydown(e) {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
    // Linked overlay instances own their keyboard input; global app shortcuts
    // must not mutate the inert origin or the main view underneath the stack.
    if (hasOverlayStack() && e.key !== 'Escape') return;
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
    if (mod && e.shiftKey && !e.altKey && (e.key === 's' || e.key === 'S') && __ctx.getOverlay()) {
      e.preventDefault();
      __ctx.addSubtaskToCurrent();
      return;
    }
    if (isEditableFocus() || mod || e.altKey) return;
    if (__ctx.getOverlay() || __ctx.projectOverlay.isOpen()) {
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
      __ctx.newTask();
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

  return { palette, shortcutHelp, handleShortcutKeydown, openShortcutHelp, openPalette };
}
