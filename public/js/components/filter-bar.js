'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, escapeHtml, $ } from '../core/format.js';

export function createFilterBar({ state, LISTS, KANBAN_COLS, render }) {
function renderTagFilter(main, tagCounts, listCounts = null) {
  const btn = main.querySelector('#filter-btn');
  const pop = main.querySelector('#filter-pop');
  const listEl = main.querySelector('#filter-list');
  const foot = main.querySelector('#filter-foot');
  const inp = main.querySelector('#filter-search');
  const activeEl = main.querySelector('#active-filters');
  if (!btn || !pop) return;

  const n = state.tags.length + (listCounts ? state.lists.length : 0);
  btn.innerHTML = `${iconSvg('filter', 'icon-filter button-icon')}${tr('Filter')}${n ? ` <span class="filter-count">${n}</span>` : ' <span class="filter-caret">▾</span>'}`;
  btn.classList.toggle('has-filters', n > 0);
  btn.setAttribute('aria-expanded', String(state.panelOpen));
  btn.setAttribute('aria-label', n ? tr('Filter, {n} aktiv', { n }) : tr('Nach Tags filtern'));
  pop.hidden = !state.panelOpen;

  const tags = [...tagCounts.keys()].sort((a, b) => (tagCounts.get(b) - tagCounts.get(a)) || a.localeCompare(b, 'de'));
  let rowsHtml = '';
  if (listCounts) {
    rowsHtml += `<div class="filter-section">${tr('Kategorien')}</div>`;
    rowsHtml += KANBAN_COLS.map((id) => {
      const meta = LISTS.find((l) => l.id === id);
      const on = state.lists.includes(id);
      return `<button type="button" class="filter-row" role="option" data-list="${id}" data-name="${meta.name.toLowerCase()}" aria-checked="${on}">` +
        `<span class="filter-check">${on ? '✓' : ''}</span>` +
        `<span class="filter-name"><span class="filter-cat-icon">${iconSvg(meta.icon, `icon-${meta.color}`)}</span>${meta.name}</span>` +
        `<span class="filter-num">${listCounts.get(id) || 0}</span></button>`;
    }).join('');
    rowsHtml += `<div class="filter-section">${tr('Tags')}</div>`;
  }
  if (tags.length) {
    rowsHtml += tags.map((tag) => {
      const on = state.tags.includes(tag);
      return `<button type="button" class="filter-row" role="option" data-tag="${escapeHtml(tag)}" aria-checked="${on}">` +
        `<span class="filter-check">${on ? '✓' : ''}</span>` +
        `<span class="filter-name">${escapeHtml(tag)}</span>` +
        `<span class="filter-num">${tagCounts.get(tag)}</span></button>`;
    }).join('');
  }
  if (rowsHtml) {
    listEl.innerHTML = rowsHtml;
  } else {
    listEl.innerHTML = `<div class="filter-none">${tr('Keine Tags in dieser Liste.')}</div>`;
  }

  const applyQuery = () => {
    const query = state.tagQuery.trim().toLowerCase();
    for (const row of listEl.querySelectorAll('.filter-row')) {
      const key = row.dataset.tag || row.dataset.name || '';
      row.hidden = !!(query && !key.includes(query));
    }
  };
  inp.value = state.tagQuery;
  inp.oninput = () => { state.tagQuery = inp.value; applyQuery(); };
  inp.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      state.panelOpen = false;
      pop.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      btn.focus();
    }
  };
  applyQuery();

  for (const row of listEl.querySelectorAll('.filter-row')) {
    row.onclick = () => {
      if (row.dataset.list) {
        // Kategorie-Filter (OVERVIEW)
        const id = row.dataset.list;
        state.lists = state.lists.includes(id) ? state.lists.filter((x) => x !== id) : [...state.lists, id];
      } else {
        const tag = row.dataset.tag;
        state.tags = state.tags.includes(tag) ? state.tags.filter((x) => x !== tag) : [...state.tags, tag];
      }
      state.refocus = true;
      render();
    };
  }

  foot.innerHTML = `<span class="filter-foot-count">${n ? tr('{n} aktiv', { n }) : tr('keine Auswahl')}</span>`;
  if (n) {
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'link-btn';
    clr.textContent = tr('Alle löschen');
    clr.onclick = () => { state.tags = []; state.lists = []; state.refocus = true; render(); };
    foot.appendChild(clr);
  }

  // Aktive Filter immer sichtbar – auch wenn das Popover zu ist
  activeEl.innerHTML = '';
  if (listCounts) {
    for (const id of state.lists) {
      const meta = LISTS.find((l) => l.id === id);
      if (!meta) continue;
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'pill active filter-pill';
      c.setAttribute('aria-label', tr('Filter {name} entfernen', { name: meta.name }));
      c.innerHTML = `<span class="filter-cat-icon">${iconSvg(meta.icon, `icon-${meta.color}`)}</span><span class="x" aria-hidden="true">×</span>`;
      c.querySelector('span:not(.x)').textContent = meta.name;
      c.onclick = () => { state.lists = state.lists.filter((x) => x !== id); render(); };
      activeEl.appendChild(c);
    }
  }
  for (const tag of state.tags) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'pill active filter-pill';
    c.setAttribute('aria-label', tr('Filter {tag} entfernen', { tag }));
    c.innerHTML = '<span></span><span class="x" aria-hidden="true">×</span>';
    c.firstElementChild.textContent = tag;
    c.onclick = () => { state.tags = state.tags.filter((x) => x !== tag); render(); };
    activeEl.appendChild(c);
  }

  btn.onclick = () => {
    state.panelOpen = !state.panelOpen;
    if (state.panelOpen) state.tagQuery = '';
    pop.hidden = !state.panelOpen;
    btn.setAttribute('aria-expanded', String(state.panelOpen));
    if (state.panelOpen) {
      inp.value = '';
      applyQuery();
      setTimeout(() => inp.focus(), 0);
    }
  };

  if (state.panelOpen && state.refocus) {
    state.refocus = false;
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
}

  return renderTagFilter;
}
