'use strict';

/**
 * Inline project-description search view backed by the central content API.
 */

import { createContentSearchController } from '../../components/content-search-controller.js';

/**
 * Mounts the project-scoped search field and grouped results.
 * @param {object} options Search view configuration.
 * @param {HTMLElement} options.toolbar Editor toolbar to extend.
 * @param {object} options.api API exposing `searchContent`.
 * @param {() => string} options.getProjectId Current project id provider.
 * @param {string[]} options.types Search document types for this editor mode.
 * @param {(match: object) => void} options.selectResult Opens or focuses a result.
 * @param {(key: string, values?: object) => string} options.tr Translation function.
 * @param {(name: string) => string} options.iconSvg Returns an icon's SVG markup.
 * @param {string} [options.initialQuery] Query restored across editor modes.
 * @param {(query: string) => void} [options.onQueryChange] Persists the query.
 * @returns {() => void} Cleanup for timers and pending requests.
 */
export function mountProjectDescriptionSearch({
  toolbar, api, getProjectId, types, selectResult, tr, iconSvg, initialQuery = '', onQueryChange = () => {},
}) {
  const history = toolbar?.querySelector('.editor-history-controls');
  if (!toolbar || !history) return () => {};
  const { field, input, results } = createSearchElements(tr, iconSvg);
  input.value = initialQuery;
  toolbar.insertBefore(field, history);
  const controller = createContentSearchController((options) => api.searchContent({
    q: options.query, types: options.types, projectId: options.projectId,
    limit: options.limit, offset: options.offset, signal: options.signal,
  }), 180);
  const state = { query: initialQuery.trim(), matches: [], total: 0, loadingMore: false, open: Boolean(initialQuery.trim()) };
  const deps = { controller, getProjectId, types, selectResult, tr, input, results, onQueryChange, state };
  input.addEventListener('input', () => search(deps, input.value));
  input.addEventListener('focus', () => {
    if (state.suppressNextFocusOpen) {
      state.suppressNextFocusOpen = false;
      return;
    }
    if (!state.query) return;
    state.open = true;
    renderResults(deps);
  });
  input.addEventListener('click', () => {
    if (!state.query || state.open) return;
    state.open = true;
    renderResults(deps);
  });
  const handleKeydown = (event) => {
    if (field.contains(event.target)) handleSearchKey(event, input, results, deps);
  };
  document.addEventListener('keydown', handleKeydown, true);
  const closeOutside = (event) => {
    if (field.contains(event.target) || !state.open) return;
    state.open = false;
    renderResults(deps);
  };
  document.addEventListener('pointerdown', closeOutside, true);
  if (input.value) search(deps, input.value);
  return () => {
    controller.cancel();
    document.removeEventListener('keydown', handleKeydown, true);
    document.removeEventListener('pointerdown', closeOutside, true);
  };
}

function createSearchElements(tr, iconSvg) {
  const field = document.createElement('div');
  field.className = 'project-description-search-wrap';
  const label = document.createElement('label');
  label.className = 'project-description-search';
  const icon = document.createElement('span');
  icon.className = 'search-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = iconSvg('search');
  const input = document.createElement('input');
  input.type = 'search';
  input.setAttribute('aria-label', tr('Inhalte suchen'));
  input.placeholder = tr('Suchen …');
  input.setAttribute('aria-controls', 'project-description-search-results');
  input.setAttribute('aria-expanded', 'false');
  input.autocomplete = 'off';
  input.spellcheck = false;
  label.append(icon, input);
  const results = document.createElement('div');
  results.id = 'project-description-search-results';
  results.className = 'project-description-search-results';
  results.dataset.testid = 'description-search-results';
  results.setAttribute('role', 'region');
  results.setAttribute('aria-label', tr('Suchtreffer'));
  results.setAttribute('aria-live', 'polite');
  results.hidden = true;
  field.append(label, results);
  return { field, input, results };
}

function search(deps, query) {
  const state = deps.state;
  state.query = query.trim();
  state.open = Boolean(state.query);
  state.matches = [];
  state.total = 0;
  state.loadingMore = false;
  deps.onQueryChange(query);
  if (!state.query) {
    deps.controller.cancel();
    return renderResults(deps);
  }
  requestResults(deps, false);
}

function requestResults(deps, append) {
  const state = deps.state;
  const query = state.query;
  const offset = append ? state.matches.length : 0;
  deps.controller.schedule({
    query, types: deps.types, projectId: deps.getProjectId(), limit: 50, offset,
    onLoading: () => {
      state.loadingMore = append;
      if (append) {
        const more = deps.results.querySelector('.project-description-search-more');
        if (more) {
          more.textContent = deps.tr('Suche läuft …');
          more.setAttribute('aria-disabled', 'true');
        }
        return;
      }
      if (!append) {
        state.matches = [];
        state.total = 0;
      }
      renderResults(deps, deps.tr('Suche läuft …'));
    },
    onResults: (response) => {
      if (query !== deps.input.value.trim()) return;
      const restoreMoreFocus = append && deps.results.querySelector('.project-description-search-more') === document.activeElement;
      const previousMatchCount = state.matches.length;
      state.matches = append ? [...state.matches, ...(response.results || [])] : (response.results || []);
      state.total = deps.types.reduce((sum, type) => sum + (response.counts?.[type] || 0), 0);
      state.loadingMore = false;
      renderResults(deps);
      if (restoreMoreFocus) {
        const more = deps.results.querySelector('.project-description-search-more');
        const newResult = deps.results.querySelectorAll('.project-description-search-result')[previousMatchCount];
        (more || newResult || deps.input).focus();
      }
    },
    onError: () => {
      const restoreMoreFocus = append && deps.results.querySelector('.project-description-search-more') === document.activeElement;
      state.loadingMore = false;
      renderResults(deps, deps.tr('Suche fehlgeschlagen.'));
      if (restoreMoreFocus) deps.results.querySelector('.project-description-search-more')?.focus();
    },
  });
}

function renderResults(deps, status = '') {
  const { results: root, input, state, tr, selectResult } = deps;
  root.replaceChildren();
  if (!state.query || !state.open) {
    root.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    return;
  }
  root.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  const summary = document.createElement('div');
  summary.className = 'project-description-search-summary';
  summary.textContent = status || (state.total
    ? `${state.total} ${tr('Suchtreffer')}`
    : tr('Keine Inhaltstreffer gefunden.'));
  root.appendChild(summary);
  const groups = new Map();
  for (const match of state.matches) appendSearchResult(groups, root, match, tr, selectResult);
  if (state.matches.length < state.total) appendLoadMore(root, deps);
}

function appendLoadMore(root, deps) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'project-description-search-more';
  button.textContent = deps.state.loadingMore ? deps.tr('Suche läuft …') : deps.tr('Weitere Treffer laden');
  button.setAttribute('aria-disabled', String(deps.state.loadingMore));
  button.addEventListener('click', () => {
    if (!deps.state.loadingMore) requestResults(deps, true);
  });
  root.appendChild(button);
}

function appendSearchResult(groups, root, match, tr, selectResult) {
  const isPage = match.type === 'project_page';
  const key = isPage ? match.id : 'description';
  let group = groups.get(key);
  if (!group) {
    group = document.createElement('div');
    group.className = 'project-description-search-group';
    const heading = document.createElement('div');
    heading.className = 'project-description-search-page';
    heading.textContent = isPage ? match.title
      : (match.titleMatched && !match.bodyMatched ? tr('Projektname') : tr('Beschreibung'));
    group.appendChild(heading);
    groups.set(key, group);
    root.appendChild(group);
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'project-description-search-result';
  button.dataset.testid = 'description-search-result';
  button.dataset.pageId = isPage ? match.id : '';
  button.textContent = match.titleMatched && !match.bodyMatched
    ? tr('Treffer im Titel: {title}', { title: match.title })
    : match.snippet;
  button.addEventListener('click', () => selectResult(match));
  group.appendChild(button);
}

function handleSearchKey(event, input, results, deps) {
  const first = results.querySelector('.project-description-search-result');
  if (event.key === 'Escape' && (deps.state.open || input.value)) {
    event.preventDefault();
    event.stopPropagation();
    const shouldRefocus = document.activeElement !== input;
    if (deps.state.open) {
      deps.state.open = false;
      renderResults(deps);
    } else {
      input.value = '';
      search(deps, '');
    }
    if (shouldRefocus) deps.state.suppressNextFocusOpen = true;
    input.focus();
  } else if (event.target === input && event.key === 'ArrowDown' && first && deps.state.open) {
    event.preventDefault();
    first.focus();
  } else if (event.target === input && event.key === 'Enter' && first && deps.state.open) {
    event.preventDefault();
    first.click();
  }
}
