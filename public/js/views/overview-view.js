'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, $, fmtDate, prioClass } from '../core/format.js';
import { sortTasks, setSort, buildSortPills } from '../core/sort.js';
import { consumeSuppressClick } from '../components/drag-state.js';
import { hideKtTip, showKtTipSoon } from '../components/tooltip.js';

let overviewMode = (function () {
  try { return localStorage.getItem('overviewMode') === 'list' ? 'list' : 'kanban'; } catch { return 'kanban'; }
})();

export function getOverviewMode() { return overviewMode; }

export function createOverviewView({
  LISTS, KANBAN_COLS, tasksIn, matchesSearch, taskRow, render,
  renderFilterBar, makeDraggable, openTask, subBadge,
  getFilterTags, setFilterTags, getFilterLists, setFilterLists,
  getListSearch, setListSearch,
}) {
/* Alle offenen Aufgaben über die vier Listen (für OVERVIEW) */
function overviewTasks() {
  let tasks = [
    ...tasksIn('inbox'), ...tasksIn('working'),
    ...tasksIn('backlog'), ...tasksIn('waiting'),
  ];
  const total = tasks.length;
  const q = getListSearch().trim().toLowerCase();
  if (q) tasks = tasks.filter((t) => matchesSearch(t, q));
  const tagCounts = new Map();
  for (const t of tasks) for (const g of t.tags || []) tagCounts.set(g, (tagCounts.get(g) || 0) + 1);
  setFilterTags(getFilterTags().filter((g) => tagCounts.has(g)));
  if (getFilterTags().length) tasks = tasks.filter((t) => getFilterTags().every((g) => (t.tags || []).includes(g)));
  // Kategorie-Filter (OVERVIEW): nur Aufgaben der gewählten Listen
  const listCounts = new Map();
  for (const t of tasks) listCounts.set(t.list, (listCounts.get(t.list) || 0) + 1);
  setFilterLists(getFilterLists().filter((id) => listCounts.has(id)));
  if (getFilterLists().length) tasks = tasks.filter((t) => getFilterLists().includes(t.list));
  tasks = sortTasks(tasks, 'overview');
  return { tasks, total, tagCounts, listCounts, q };
}

/* Tooltip für abgeschnittene Kartentitel: erscheint nach kurzem Verweilen,
   nur wenn der Titel tatsächlich mehr als 2 Zeilen braucht. */

function renderOverview(main) {
  const { tasks, total, tagCounts, listCounts, q } = overviewTasks();
  const shown = tasks.length;
  const taskWord = total === 1 ? tr('Aufgabe') : tr('Aufgaben');
  const subText = (q || getFilterTags().length)
    ? tr('{shown} von {total} {tasks} (gefiltert)', { shown, total, tasks: taskWord })
    : tr('{shown} offene {tasks}', { shown, tasks: shown === 1 ? tr('Aufgabe') : tr('Aufgaben') });
  main.innerHTML = `
    <div class="list-bar list-bar-overview">
      <h1>${iconSvg('layout-dashboard', 'icon-overview title-icon')}OVERVIEW</h1>
      <div class="subtitle">${subText}${overviewMode === 'kanban' ? tr(' · Mit der Maus zwischen den Spalten ziehen · Sortierung gilt für alle Spalten') : ''}</div>
    </div>
    <div class="search-row">
      <div class="view-toggle" id="view-toggle" title="${tr('Ansicht umschalten')}">
        <button type="button" data-mode="kanban">Board</button>
        <button type="button" data-mode="list">${tr('Liste')}</button>
      </div>
      <div class="search-field">
        <span class="search-icon">${iconSvg('search', 'icon-search')}</span>
        <input id="list-search" data-testid="search-input" placeholder="${tr('Aufgaben durchsuchen …')}" value="" />
        ${getListSearch() ? `<button id="search-clear" title="${tr('Filter löschen')}">✕</button>` : ''}
      </div>
    </div>
    <div class="list-toolbar">
      <div class="filter-wrap">
        <button type="button" class="filter-btn" id="filter-btn" aria-haspopup="dialog" aria-expanded="false"></button>
        <div class="filter-pop" id="filter-pop" role="dialog" aria-label="${tr('Nach Tags filtern')}" hidden>
          <div class="filter-search">
            <span class="search-icon">${iconSvg('search', 'icon-search')}</span>
            <input id="filter-search" placeholder="${tr('Tag filtern …')}" value="" aria-label="${tr('Tags durchsuchen …')}" />
          </div>
          <div class="filter-list" id="filter-list" role="listbox" aria-multiselectable="true"></div>
          <div class="filter-foot" id="filter-foot"></div>
        </div>
      </div>
      <div class="active-filters" id="active-filters"></div>
      <span class="toolbar-spacer"></span>
      <div class="sort-pills" id="sort-pills"></div>
    </div>
    ${overviewMode === 'kanban' ? '<div class="kanban" id="kanban"></div>' : `
    <div class="task-list" id="task-list"></div>
    <div class="empty" style="display:none">${q ? tr('Nichts gefunden.') : `${tr('Nichts offen.')} ${iconSvg('sparkles', 'icon-done inline-icon')}`}</div>`}
  `;
  // Suchfeld mit Wert + Fokus/Caret wiederherstellen (render() baut neu)
  const searchInput = $('#list-search');
  searchInput.value = getListSearch();
  let caret = null;
  searchInput.oninput = () => {
    setListSearch(searchInput.value);
    caret = searchInput.selectionStart;
    render();
    const inp = $('#list-search');
    if (inp) { inp.focus(); inp.setSelectionRange(caret, caret); }
  };
  searchInput.onkeydown = (e) => { if (e.key === 'Escape') { setListSearch(''); render(); } };
  const clearBtn = $('#search-clear');
  if (clearBtn) clearBtn.onclick = () => { setListSearch(''); render(); };

  buildSortPills($('#sort-pills'), 'overview', (field, dir) => {
    setSort('overview', field, dir);
    render();
  });
  renderFilterBar(main, tagCounts, listCounts);
  const vt = $('#view-toggle');
  for (const b of vt.querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.mode === overviewMode);
    b.onclick = () => {
      if (overviewMode === b.dataset.mode) return;
      overviewMode = b.dataset.mode;
      try { localStorage.setItem('overviewMode', overviewMode); } catch { /* egal */ }
      render();
    };
  }

  if (overviewMode === 'list') {
    const listEl = $('#task-list');
    if (!tasks.length) { main.querySelector('.empty').style.display = ''; return; }
    for (const t of tasks) listEl.appendChild(taskRow(t));
    return;
  }

  const board = $('#kanban');
  board.addEventListener('scroll', hideKtTip, true);
  for (const colId of KANBAN_COLS) {
    const meta = LISTS.find((l) => l.id === colId);
    const colTasks = tasks.filter((t) => t.list === colId);
    const col = document.createElement('div');
    col.className = 'kcol drop-target';
    col.dataset.list = colId;
    col.innerHTML = `<h3><span>${iconSvg(meta.icon, `icon-${meta.color} section-icon`)}${meta.name}</span><span class="kcount">${colTasks.length}</span></h3><div class="kcards"></div>`;
    const cards = col.querySelector('.kcards');
    if (!colTasks.length) cards.innerHTML = '<div class="kempty">— leer —</div>';
    for (const t of colTasks) {
      const card = document.createElement('div');
      card.className = 'kcard';
      const prio = `<span class="prio ${prioClass(t.priority)}">P${t.priority || 5}</span>`;
      const tags = (t.tags || []).map((g) => `<span class="tag">${g}</span>`).join('');
      let extra = '';
      if (t.waitingFor) extra += ` · wartet auf ${t.waitingFor}`;
      if (t.due) extra += ` · fällig ${fmtDate(t.due)}`;
      card.innerHTML = `<div class="kt"></div><div class="kbadges">${prio}${tags}${subBadge(t)}</div><div class="kmeta">${extra}</div>`;
      card.querySelector('.kt').textContent = t.title;
      const ktEl = card.querySelector('.kt');
      card.addEventListener('mouseenter', () => {
        hideKtTip();
        if (ktEl.scrollHeight > ktEl.clientHeight + 1) {
          showKtTipSoon(ktEl, t.title);
        }
      });
      card.addEventListener('mouseleave', hideKtTip);
      card.addEventListener('mousedown', hideKtTip);
      card.onclick = () => {
        if (consumeSuppressClick()) return;
        openTask(t.id);
      };
      makeDraggable(card, t);
      cards.appendChild(card);
    }
    board.appendChild(col);
  }
}

  return renderOverview;
}
