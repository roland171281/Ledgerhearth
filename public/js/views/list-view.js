'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, $ } from '../core/format.js';
import { sortTasks, setSort, buildSortPills } from '../core/sort.js';

export function createListView({
  state, LISTS, tasksIn, matchesSearch, addTask, taskRow, render,
  renderFilterBar, openTrashModal,
}) {
function renderList(main, listId) {
  const meta = LISTS.find((l) => l.id === listId);
  let tasks = tasksIn(listId);
  const total = tasks.length;

  // Text filter (case-insensitive): title, tags, waiting-for, note text
  const q = state.search.trim().toLowerCase();
  if (q) tasks = tasks.filter((t) => matchesSearch(t, q));

  // Tag counts: after search, before tag filter (shows what selecting a tag would yield)
  const tagCounts = new Map();
  for (const t of tasks) for (const g of t.tags || []) tagCounts.set(g, (tagCounts.get(g) || 0) + 1);
  state.tags = state.tags.filter((g) => tagCounts.has(g));
  if (state.tags.length) tasks = tasks.filter((t) => state.tags.every((g) => (t.tags || []).includes(g)));

  // Sorting by this list's saved choice
  tasks = sortTasks(tasks, listId);

  const shown = tasks.length;
  const taskWord = total === 1 ? tr('Aufgabe') : tr('Aufgaben');
  const subText = q || state.tags.length
    ? tr('{shown} von {total} {tasks} (gefiltert)', { shown, total, tasks: taskWord })
    : (listId === 'done'
      ? tr('{shown} erledigte {tasks}', { shown, tasks: shown === 1 ? tr('Aufgabe') : tr('Aufgaben') })
      : tr('{shown} offene {tasks}', { shown, tasks: shown === 1 ? tr('Aufgabe') : tr('Aufgaben') }));

  main.innerHTML = `
    <div class="list-bar list-bar-${listId}">
      <h1>${iconSvg(meta.icon, `icon-${meta.color} title-icon`)}${meta.name}</h1>
      <div class="subtitle">${subText}${listId === 'done' ? ` · <button class="trash-link" id="open-trash-btn">${iconSvg('trash-2', 'icon-danger button-icon')} ${tr('Papierkorb')}</button>` : ''}</div>
      ${(listId === 'working' || listId === 'done') ? '' : `
      <div class="quickadd">
        <input id="qa" data-testid="quick-add-input" placeholder="${tr('Neue Aufgabe … (Enter)')}" autofocus />
        <button id="qa-btn" data-testid="quick-add-btn">${tr('Hinzufügen')}</button>
      </div>`}
    </div>
    <div class="search-row">
      <span class="search-icon">${iconSvg('search', 'icon-search')}</span>
      <input id="list-search" data-testid="search-input" type="search" name="task_search" placeholder="${tr('Aufgaben durchsuchen …')}" value="" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" />
      ${state.search ? `<button id="search-clear" title="${tr('Filter löschen')}">✕</button>` : ''}
    </div>
    <div class="list-toolbar">
      <div class="filter-wrap">
        <button type="button" class="filter-btn" id="filter-btn" aria-haspopup="dialog" aria-expanded="false"></button>
        <div class="filter-pop" id="filter-pop" role="dialog" aria-label="${tr('Nach Tags filtern')}" hidden>
          <div class="filter-search">
            <span class="search-icon">${iconSvg('search', 'icon-search')}</span>
            <input id="filter-search" placeholder="${tr('Tag filtern …')}" value="" aria-label="${tr('Tags durchsuchen …')}" autocomplete="off" spellcheck="false" />
          </div>
          <div class="filter-list" id="filter-list" role="listbox" aria-multiselectable="true"></div>
          <div class="filter-foot" id="filter-foot"></div>
        </div>
      </div>
      <div class="active-filters" id="active-filters"></div>
      <span class="toolbar-spacer"></span>
      <div class="sort-pills" id="sort-pills" data-testid="sort-pills"></div>
    </div>
    <div class="task-list" id="task-list" data-testid="task-list"></div>
    <div class="empty-state" style="display:none">${q ? tr('Nichts gefunden.') : `${tr('Nichts offen.')} ${iconSvg('sparkles', 'icon-done inline-icon')}`}</div>
  `;
  // Restore search field value + focus/caret (render() rebuilds the DOM)
  $('#open-trash-btn')?.addEventListener('click', openTrashModal);
  const searchInput = $('#list-search');
  searchInput.value = state.search;
  let caret = null;
  searchInput.oninput = () => {
    state.search = searchInput.value;
    caret = searchInput.selectionStart;
    render();
    const inp = $('#list-search');
    if (inp) { inp.focus(); inp.setSelectionRange(caret, caret); }
  };
  searchInput.onkeydown = (e) => {
    if (e.key === 'Escape') { state.search = ''; render(); }
  };
  const clearBtn = $('#search-clear');
  if (clearBtn) clearBtn.onclick = () => { state.search = ''; render(); };

  buildSortPills($('#sort-pills'), listId, (field, dir) => {
    setSort(listId, field, dir);
    render();
  });
  renderFilterBar(main, tagCounts);

  const listEl = $('#task-list');
  if (listId !== 'working' && listId !== 'done') {
    const add = () => {
      const v = $('#qa').value.trim();
      if (!v) return;
      addTask(v, listId);
      render();
      $('#qa')?.focus();
    };
    $('#qa-btn').onclick = add;
    $('#qa').onkeydown = (e) => { if (e.key === 'Enter') add(); };
  }

  if (!tasks.length) { main.querySelector('.empty-state').style.display = ''; return; }

  for (const t of tasks) listEl.appendChild(taskRow(t));
}


  return renderList;
}
