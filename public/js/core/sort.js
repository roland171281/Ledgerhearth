'use strict';

import { tr, i18n } from './format.js';

export const KANBAN_COLS = ['inbox', 'waiting', 'backlog', 'working'];

const SORT_STORE_KEY = 'mytodos.sort.v1';
const deCollator = {
  compare: (a, b) => String(a).localeCompare(String(b), i18n.getLocale(), { sensitivity: 'base', numeric: true }),
};

function subRatio(t) {
  const subs = t.subtasks || [];
  if (!subs.length) return 0;
  return subs.filter((s) => s.done).length / subs.length;
}

const SORT_FIELDS = {
  priority: {
    label: 'Priorität', dirs: ['hoch → niedrig', 'niedrig → hoch'],
    cmp: (a, b) => (a.priority || 5) - (b.priority || 5),
    empty: (t) => !t.priority,
  },
  due: {
    label: 'Fälligkeit', dirs: ['früheste zuerst', 'späteste zuerst'],
    cmp: (a, b) => (a.due || '').localeCompare(b.due || ''),
    empty: (t) => !t.due,
  },
  created: {
    label: 'Erstellt', dirs: ['neueste zuerst', 'älteste zuerst'],
    cmp: (a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''),
    empty: () => false,
  },
  completed: {
    label: 'Erledigt', dirs: ['neueste zuerst', 'älteste zuerst'],
    cmp: (a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''),
    empty: (t) => !t.completedAt,
  },
  title: {
    label: 'Titel', dirs: ['A–Z', 'Z–A'],
    cmp: (a, b) => deCollator.compare(a.title || '', b.title || ''),
    empty: () => false,
  },
  waiting: {
    label: 'Wartet auf', dirs: ['A–Z', 'Z–A'],
    cmp: (a, b) => deCollator.compare(a.waitingFor || '', b.waitingFor || ''),
    empty: (t) => !t.waitingFor,
  },
  progress: {
    label: 'Fortschritt', dirs: ['am weitesten', 'am wenigsten'],
    cmp: (a, b) => subRatio(b) - subRatio(a),
    empty: (t) => !(t.subtasks || []).length,
  },
  list: {
    label: 'Kategorie', dirs: ['INBOX → WAITING', 'WAITING → INBOX'],
    // Reihenfolge wie im Board: INBOX, WORKING ON, BACKLOG, WAITING; Gleichstand über Titel
    cmp: (a, b) => (KANBAN_COLS.indexOf(a.list) - KANBAN_COLS.indexOf(b.list)) ||
      deCollator.compare(a.title || '', b.title || ''),
    empty: () => false,
  },
};

let sortState = {};
try { sortState = JSON.parse(localStorage.getItem(SORT_STORE_KEY)) || {}; } catch (e) { sortState = {}; }

function getSort(viewKey) {
  const def = viewKey === 'done' ? 'completed' : 'priority';
  const s = sortState[viewKey];
  const field = s && SORT_FIELDS[s.field] ? s.field : def;
  return { field, dir: s && s.dir ? 1 : 0 };
}

function setSort(viewKey, field, dir) {
  sortState[viewKey] = { field, dir: dir ? 1 : 0 };
  try { localStorage.setItem(SORT_STORE_KEY, JSON.stringify(sortState)); } catch (e) { /* Speicher voll/blockiert */ }
}

// Leere Werte immer ans Ende; Gleichstand stabil über createdAt + id
function sortTasks(tasks, viewKey) {
  const cfg = getSort(viewKey);
  const f = SORT_FIELDS[cfg.field] || SORT_FIELDS.priority;
  const sign = cfg.dir ? -1 : 1;
  return tasks.slice().sort((a, b) => {
    const ea = f.empty(a), eb = f.empty(b);
    if (ea !== eb) return ea ? 1 : -1;
    const r = f.cmp(a, b) * sign;
    if (r) return r;
    return (b.createdAt || '').localeCompare(a.createdAt || '') || String(a.id || '').localeCompare(String(b.id || ''));
  });
}

const SORT_INLINE_DEFAULT = ['priority', 'due', 'created', 'title'];
const SORT_INLINE_DONE = ['completed', 'priority', 'title', 'created'];
const SORT_INLINE_OVERVIEW = ['list', 'priority', 'due', 'created', 'title'];
const SORT_MORE = ['waiting', 'progress'];

function buildSortPills(container, viewKey, onChange) {
  if (!container) return;
  container.innerHTML = '';
  const cfg = getSort(viewKey);
  const inline = viewKey === 'done' ? SORT_INLINE_DONE
    : viewKey === 'overview' ? SORT_INLINE_OVERVIEW
    : SORT_INLINE_DEFAULT;

  for (const key of inline) {
    const def = SORT_FIELDS[key];
    const active = cfg.field === key;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pill' + (active ? ' active' : '');
    b.setAttribute('aria-pressed', String(active));
    b.innerHTML = `${tr(def.label)}${active ? ` <span class="pill-dir">${cfg.dir ? '↑' : '↓'}</span>` : ''}`;
    b.title = active
      ? tr('{label}: {dir} – Klick kehrt die Richtung um', { label: tr(def.label), dir: tr(def.dirs[cfg.dir]) })
      : tr('Nach {label} sortieren ({dir})', { label: tr(def.label), dir: tr(def.dirs[0]) });
    b.onclick = () => {
      if (active) onChange(key, cfg.dir ? 0 : 1);
      else onChange(key, 0);
    };
    container.appendChild(b);
  }

  // Rest hinter „Mehr ▾“
  const moreActive = SORT_MORE.includes(cfg.field);
  const wrap = document.createElement('div');
  wrap.className = 'pill-more';
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'pill' + (moreActive ? ' active' : '');
  more.setAttribute('aria-pressed', String(moreActive));
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  more.innerHTML = moreActive
    ? `${tr(SORT_FIELDS[cfg.field].label)} <span class="pill-dir">${cfg.dir ? '↑' : '↓'}</span>`
    : `${tr('Mehr')} <span class="pill-caret">▾</span>`;
  const menu = document.createElement('div');
  menu.className = 'pill-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  for (const key of SORT_MORE) {
    const def = SORT_FIELDS[key];
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', String(cfg.field === key));
    item.innerHTML = `<span class="check">${cfg.field === key ? '✓' : ''}</span><span>${tr(def.label)}</span>`;
    item.onclick = () => { menu.hidden = true; more.setAttribute('aria-expanded', 'false'); onChange(key, 0); };
    menu.appendChild(item);
  }
  more.onclick = () => {
    const open = menu.hidden;
    menu.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
  };
  wrap.append(more, menu);
  container.appendChild(wrap);
}

export { sortTasks, setSort, buildSortPills };
