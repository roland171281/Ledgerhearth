'use strict';

import { tr } from '../core/format.js';
import { CONTENT_SEARCH_FILTERS, getContentFilterCount } from './content-search-filters.js';
import { renderPaletteItems, updatePaletteSelection } from './command-palette-list.js';
import { createContentSearchController } from './content-search-controller.js';

/** Accessible command palette with optional asynchronous content search. */
export function createCommandPalette({ createCommand, onSearch } = {}) {
  const root = document.createElement('div');
  root.id = 'command-palette';
  root.className = 'palette-backdrop';
  root.hidden = true;
  root.innerHTML = `
    <div class="palette-card" role="dialog" aria-modal="true" aria-label="${tr('Befehlspalette')}">
      <div class="palette-tabs" role="tablist" aria-label="${tr('Palette-Modus')}">
        <button type="button" id="palette-tab-commands" role="tab" aria-selected="true">${tr('Befehle')}</button>
        <button type="button" id="palette-tab-search" role="tab" aria-selected="false">${tr('Suche')}</button>
      </div>
      <input id="palette-input" type="text" role="combobox" aria-autocomplete="list"
        aria-controls="palette-list" aria-expanded="false" autocomplete="off" spellcheck="false"
        placeholder="${tr('Befehl suchen …')}" />
      <div class="palette-search-tools" hidden>
        <div id="palette-search-filters" class="palette-search-filters" role="group" aria-label="${tr('Inhaltstyp filtern')}"></div>
        <div id="palette-project-scope" class="palette-project-scope" hidden>
          <span id="palette-project-name"></span>
          <button type="button" id="palette-project-clear" aria-label="${tr('Projektfilter entfernen')}" title="${tr('Projektfilter entfernen')}">×</button>
        </div>
      </div>
      <div class="palette-list" id="palette-list" role="listbox" aria-label="${tr('Befehle')}"></div>
      <div class="palette-foot">${tr('↑↓ Navigieren · Enter Ausführen · Esc Schließen')}</div>
    </div>`;
  document.body.appendChild(root);

  const input = root.querySelector('#palette-input');
  const list = root.querySelector('#palette-list');
  const searchTools = root.querySelector('.palette-search-tools');
  const filters = root.querySelector('#palette-search-filters');
  const commandTab = root.querySelector('#palette-tab-commands');
  const searchTab = root.querySelector('#palette-tab-search');
  const tabs = root.querySelector('.palette-tabs');
  const dialog = root.querySelector('.palette-card');
  const scope = root.querySelector('#palette-project-scope');
  const projectName = root.querySelector('#palette-project-name');
  const clearScope = root.querySelector('#palette-project-clear');
  let commands = [];
  let content = [];
  let filtered = [];
  let selected = 0;
  let previousFocus = null;
  let mode = 'commands';
  let filterId = 'all';
  let projectId = null;
  let projectLocked = false;
  let searchState = 'idle';
  let counts = {};
  const searchController = createContentSearchController(({ query, types, projectId, signal }) =>
    onSearch({ query, types, projectId, signal }));

  const isOpen = () => !root.hidden;
  const query = () => input.value.trim();
  const matches = (cmd, value) => `${cmd.label || ''} ${cmd.hint || ''} ${cmd.group || ''}`.toLowerCase().includes(value);
  const activeFilter = () => CONTENT_SEARCH_FILTERS.find((item) => item.id === filterId) || CONTENT_SEARCH_FILTERS[0];

  function renderFilters() {
    for (const button of filters.querySelectorAll('button')) {
      const filter = CONTENT_SEARCH_FILTERS.find((item) => item.id === button.dataset.filter);
      const selectedFilter = filter.id === filterId;
      button.setAttribute('aria-pressed', String(selectedFilter));
      button.classList.toggle('active', selectedFilter);
      button.querySelector('.palette-filter-count').textContent = query() && searchState === 'done'
        ? String(getContentFilterCount(filter, counts)) : '';
      button.querySelector('.palette-filter-count').hidden = !(query() && searchState === 'done');
    }
  }

  function setMode(nextMode) {
    if (projectLocked) return;
    if (mode === nextMode) return;
    mode = nextMode;
    input.value = '';
    selected = 0;
    content = [];
    counts = {};
    searchState = 'idle';
    searchController.cancel();
    searchTools.hidden = mode !== 'search';
    commandTab.setAttribute('aria-selected', String(mode === 'commands'));
    searchTab.setAttribute('aria-selected', String(mode === 'search'));
    input.placeholder = tr(mode === 'search' ? 'Inhalte suchen …' : 'Befehl suchen …');
    list.setAttribute('aria-label', tr(mode === 'search' ? 'Suchtreffer' : 'Befehle'));
    render();
    input.focus();
  }

  function createSearchStatus() {
    if (!query()) return null;
    if (searchState === 'loading') return tr('Suche läuft …');
    if (searchState === 'error') return tr('Suche fehlgeschlagen.');
    if (searchState === 'done' && !content.length) return tr('Keine Inhaltstreffer gefunden.');
    return null;
  }

  function render() {
    const q = query().toLowerCase();
    let rows = [];
    if (mode === 'commands') {
      rows = commands.filter((cmd) => !q || matches(cmd, q));
      if (q && typeof createCommand === 'function') {
        const dynamic = createCommand(query());
        if (dynamic) rows.push(dynamic);
      }
    } else {
      rows = content;
    }
    rows = rows.slice(0, 60);
    filtered = rows;
    selected = Math.max(0, Math.min(selected, filtered.length - 1));
    renderPaletteItems(list, rows, selected, execute);
    renderFilters();
    const status = mode === 'search' ? createSearchStatus() : null;
    if (status) {
      const message = document.createElement('div');
      message.className = 'palette-status';
      message.setAttribute('role', 'status');
      if (searchState === 'error') {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'palette-retry';
        retry.textContent = tr('Erneut versuchen');
        retry.onclick = () => scheduleSearch(0);
        message.append(tr('Suche fehlgeschlagen.'), ' ', retry);
      } else message.textContent = status;
      list.appendChild(message);
    }
    if (!rows.length && !status) {
      const empty = document.createElement('div');
      empty.className = 'palette-empty';
      empty.textContent = tr(mode === 'search' ? (q ? 'Keine Inhaltstreffer gefunden.' : 'Suchbegriff eingeben.') : 'Keine Befehle gefunden.');
      list.appendChild(empty);
    }
    updatePaletteSelection(list, input, selected);
  }

  function scheduleSearch(delayMs) {
    const value = query();
    content = [];
    if (!value || typeof onSearch !== 'function') {
      searchState = 'idle';
      searchController.cancel();
      render();
      return;
    }
    searchState = 'loading';
    render();
    searchController.schedule({
      query: value, types: activeFilter().types, projectId, delayMs,
      onResults: (response) => {
        if (!isOpen() || value !== query()) return;
        content = response?.items || [];
        counts = response?.counts || {};
        searchState = 'done';
        selected = 0;
        render();
      },
      onError: (error) => {
        if (!isOpen()) return;
        searchState = 'error';
        console.error('[content search]', error);
        selected = 0;
        render();
      },
    });
  }

  function selectFilter(nextFilter) {
    filterId = nextFilter;
    selected = 0;
    scheduleSearch();
    input.focus();
  }

  function close() {
    if (!isOpen()) return;
    searchController.cancel();
    root.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('palette-open');
    if (root.contains(document.activeElement)) document.activeElement.blur();
    const focus = previousFocus;
    previousFocus = null;
    if (focus && focus !== document.body && focus.isConnected && typeof focus.focus === 'function') focus.focus();
  }

  function execute(index) {
    const cmd = filtered[index];
    if (!cmd) return;
    close();
    Promise.resolve(cmd.run()).catch((err) => console.error('[palette]', err));
  }

  function open(nextCommands, opts = {}) {
    commands = nextCommands || [];
    projectId = opts.projectId || null;
    projectLocked = Boolean(opts.projectLocked && projectId);
    mode = projectLocked ? 'search' : (opts.mode || (projectId ? 'search' : 'commands'));
    tabs.hidden = projectLocked;
    clearScope.hidden = projectLocked;
    dialog.setAttribute('aria-label', tr(projectLocked ? 'In diesem Projekt suchen' : 'Befehlspalette'));
    filterId = 'all';
    projectName.textContent = opts.projectName || tr('Projekt');
    scope.hidden = !projectId || projectLocked;
    content = [];
    counts = {};
    searchState = 'idle';
    searchController.cancel();
    previousFocus = document.activeElement;
    input.value = '';
    searchTools.hidden = mode !== 'search';
    commandTab.setAttribute('aria-selected', String(mode === 'commands'));
    searchTab.setAttribute('aria-selected', String(mode === 'search'));
    input.placeholder = tr(mode === 'search' ? 'Inhalte suchen …' : 'Befehl suchen …');
    list.setAttribute('aria-label', tr(mode === 'search' ? 'Suchtreffer' : 'Befehle'));
    selected = 0;
    root.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    document.body.classList.add('palette-open');
    render();
    input.focus();
  }

  input.oninput = () => { selected = 0; mode === 'search' ? scheduleSearch() : render(); };
  commandTab.onclick = () => setMode('commands');
  searchTab.onclick = () => setMode('search');
  for (const filter of CONTENT_SEARCH_FILTERS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'palette-filter-badge';
    button.dataset.filter = filter.id;
    button.setAttribute('aria-pressed', 'false');
    button.textContent = tr(filter.label);
    const count = document.createElement('span');
    count.className = 'palette-filter-count';
    count.hidden = true;
    button.appendChild(count);
    button.onclick = () => selectFilter(filter.id);
    filters.appendChild(button);
  }
  clearScope.onclick = () => {
    if (projectLocked) return;
    projectId = null;
    scope.hidden = true;
    scheduleSearch();
    input.focus();
  };
  input.onkeydown = (e) => {
    if (!isOpen()) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const direction = e.key === 'ArrowDown' ? 1 : -1;
      selected = Math.max(0, Math.min(filtered.length - 1, selected + direction));
      updatePaletteSelection(list, input, selected);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      selected = e.key === 'Home' ? 0 : Math.max(0, filtered.length - 1);
      updatePaletteSelection(list, input, selected);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(selected);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen()) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });

  return { open, close, isOpen };
}
