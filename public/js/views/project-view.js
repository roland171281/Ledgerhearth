'use strict';

import { api } from '../core/api.js';
import { iconSvg } from '../core/icons.js';
import { tr, $, fmtTime, fmtDateShort, fmtHours, i18n, todayStr, prioClass } from '../core/format.js';
import { askConfirm } from '../components/modals.js';
import { buildEditor } from '../components/rich-editor.js';
import { createPagesEditor } from '../components/pages-editor.js';
import { sortTasks } from '../core/sort.js';
import { startCommentEdit } from '../components/comment-edit.js';
import { buildTextDiffEl } from '../core/history-diff.js';
import { dueBadge } from '../components/due-badge.js';

/**
 * Projects list view (sidebar category "PROJEKTE"): all projects as rows.
 * Clicking a project opens it as a full-window overlay exactly like a task
 * (see createProjectOverlay below); clicking a task inside that overlay
 * opens the task window above it (smaller by the backdrop padding), and
 * closing the task returns to the still-open project window.
 */
export function createProjectsView({ getData, render, loadAllData, projectCounts, onOpenProject }) {
  let projectsSearch = '';

  function renderProjects(main) {
    const all = getData().projects || [];
    const q = projectsSearch.trim().toLowerCase();
    const shown = q ? all.filter((p) => p.name.toLowerCase().includes(q)) : all;
    const active = all.filter((p) => p.status === 'active').length;
    const taskWord = active === 1 ? tr('aktives Projekt') : tr('aktive Projekte');

    main.innerHTML = `
      <div class="list-bar list-bar-projects">
        <h1>${iconSvg('folder', 'icon-projects title-icon')}${tr('PROJEKTE')}</h1>
        <div class="subtitle">${active} ${taskWord}${q ? ` · ${tr('{shown} von {total} gefiltert', { shown: shown.length, total: all.length })}` : ''}</div>
        <div class="quickadd">
          <input id="projects-qa" data-testid="project-create-name" placeholder="${tr('Neues Projekt … (Enter)')}" autocomplete="off" spellcheck="false" />
          <button id="projects-qa-btn" data-testid="project-create-submit">${tr('Hinzufügen')}</button>
        </div>
        <div id="projects-error" class="project-create-error" hidden></div>
      </div>
      <div class="search-row">
        <span class="search-icon">${iconSvg('search', 'icon-search')}</span>
        <input id="projects-search" data-testid="projects-search" type="search" name="project_search" placeholder="${tr('Projekte durchsuchen …')}" autocomplete="off" spellcheck="false" />
        ${q ? `<button id="projects-search-clear" title="${tr('Filter löschen')}">✕</button>` : ''}
      </div>
      <div class="projects-view" data-testid="projects-view"></div>`;

    const wrap = main.querySelector('[data-testid="projects-view"]');
    const sections = [
      { status: 'active', label: tr('aktiv') },
      { status: 'completed', label: tr('abgeschlossen') },
      { status: 'archived', label: tr('archiviert') },
    ];
    for (const sec of sections) {
      const items = shown.filter((p) => p.status === sec.status);
      if (!items.length && sec.status !== 'active') continue;
      const box = document.createElement('section');
      box.className = 'projects-section';
      box.innerHTML = `<h3>${sec.label}<span class="kcount">${items.length}</span></h3>`;
      for (const p of items) {
        const counts = projectCounts(p.id);
        const pct = counts.total ? Math.round((counts.done / counts.total) * 100) : 0;
        const row = document.createElement('div');
        row.className = 'project-row' + (p.status !== 'active' ? ' is-finished' : '');
        row.dataset.testid = 'project-row';
        row.dataset.projectId = p.id;
        row.title = p.name;
        const owners = (p.members || []).filter((m) => m.role === 'owner');
        const ownerNames = owners.map((m) => m.displayName || m.username);
        const ownerLabel = ownerNames.length ? `${ownerNames[0]}${ownerNames.length > 1 ? ` +${ownerNames.length - 1}` : ''}` : '';
        row.innerHTML = `
          ${iconSvg('folder', 'project-list-icon')}
          ${ownerLabel ? `<span class="project-row-owner" title="${ownerNames.join(', ')}">${iconSvg('user-round', 'project-row-owner-icon')}${ownerLabel}</span>` : ''}
          <span class="project-row-name"></span>
          ${p.members && p.members.length > 1 ? `<span class="project-shared-badge">${iconSvg('user-round', 'shared-badge-icon')}${tr('Geteilt')} · ${p.members.length}</span>` : ''}
          <span class="project-row-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></span>
          <span class="project-row-meta">${tr('{done} von {total} erledigt', { done: counts.done, total: counts.total })}</span>`;
        row.querySelector('.project-row-name').textContent = p.name;
        row.onclick = () => onOpenProject(p.id);
        box.appendChild(row);
      }
      if (!items.length) {
        box.insertAdjacentHTML('beforeend', `<div class="empty-state">${q ? tr('Keine Projekte gefunden.') : tr('Noch keine Projekte.')}</div>`);
      }
      wrap.appendChild(box);
    }

    const search = main.querySelector('#projects-search');
    search.value = projectsSearch;
    let caret = null;
    search.oninput = () => {
      projectsSearch = search.value;
      caret = search.selectionStart;
      render();
      const input = document.querySelector('#projects-search');
      if (input) { input.focus(); input.setSelectionRange(caret, caret); }
    };
    search.onkeydown = (e) => { if (e.key === 'Escape') { projectsSearch = ''; render(); } };
    const clear = main.querySelector('#projects-search-clear');
    if (clear) clear.onclick = () => { projectsSearch = ''; render(); };

    const input = main.querySelector('#projects-qa');
    const error = main.querySelector('#projects-error');
    const add = async () => {
      const name = input.value.trim();
      if (!name) { error.textContent = tr('Projektname darf nicht leer sein'); error.hidden = false; input.focus(); return; }
      error.hidden = true;
      try {
        await api.createProject({ name });
        input.value = '';
        await loadAllData();
        render();
        document.querySelector('#projects-qa')?.focus();
      } catch (e) {
        error.textContent = (e && e.message) || tr('Projekt konnte nicht erstellt werden.');
        error.hidden = false;
        input.focus();
      }
    };
    main.querySelector('#projects-qa-btn').onclick = add;
    input.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); add(); }
      if (e.key === 'Escape') { input.value = ''; input.blur(); }
    };
    if (!q && !all.length) input.focus();
  }

  return renderProjects;
}

/**
 * Project overlay: opens exactly like the task overlay (full-window card).
 * The backdrop has 20px padding (tasks: 40px), so a task opened from here
 * sits 20px inset on every side inside the project window; closing it
 * returns to this still-open project window.
 * Top: title/status/actions, then the rich-text description (like a task
 * note, images included), then the project's tasks grouped by GTD list.
 */
export function createProjectOverlay({
  getData, getView, setView, render, LISTS, taskRow, addTask, patchTaskRemote,
  projectById, projectCounts, loadAllData, openTask, subBadge, addComment, completeTask, reopenTask,
}) {
  let openId = null;
  let dom = null; // { root, builtFor, els }
  let pendingDesc = null; // { id, html } — survives project switches until flushed
  let descTimer = null;
  let descCollapsed = false;
  let tasksCollapsed = false;
  let showAllTaskComments = false;

  function plainText(html) {
    const node = document.createElement('div');
    node.innerHTML = String(html || '').replace(/<\/(p|div|li|h[1-6]|ul|ol)>/gi, '$& ');
    return (node.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function initials(name) {
    return String(name || '?').trim().split(/\s+/).map((x) => x[0] || '').slice(0, 2).join('').toUpperCase();
  }

  const OWNER_COLORS = ['#5b8cff', '#d97706', '#2a9d8f', '#a855f7', '#db2777', '#64748b'];
  function ownerColor(name) {
    let h = 0;
    for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return OWNER_COLORS[h % OWNER_COLORS.length];
  }

  function membersPanel(project) {
    const members = project.members || [];
    if (!members.length) return '';
    const owner = project.role === 'owner';
    const chips = members.map((m) => {
      const role = m.role === 'owner' ? tr('Owner') : m.role === 'editor' ? tr('Editor') : tr('Viewer');
      return `<span class="project-member-chip" data-role="${m.role}" title="${m.displayName || m.username} (${role})">${iconSvg('user-round', 'project-member-icon')}<span>${m.displayName || m.username}</span></span>`;
    }).join('');
    return `<div class="project-members-panel" data-el="membersPanel" title="${owner ? tr('Mitglieder verwalten') : tr('Projektmitglieder')}"${owner ? ' role="button" tabindex="0"' : ''}>
      <span class="project-members-icon">${iconSvg('users')}</span><span class="project-members-sep"></span><span class="project-member-chips">${chips}</span>
    </div>`;
  }

  async function refresh() {
    await loadAllData();
    render();
  }

  function flushDescription() {
    if (descTimer) { clearTimeout(descTimer); descTimer = null; }
    if (pendingDesc !== null) {
      const { id, html } = pendingDesc;
      pendingDesc = null;
      api.patchProject(id, { description: html }).catch((e) => console.error('[patchProject description]', e));
    }
  }

  function scheduleDescription(id, html) {
    pendingDesc = { id, html };
    if (descTimer) clearTimeout(descTimer);
    descTimer = setTimeout(() => {
      descTimer = null;
      const pending = pendingDesc;
      pendingDesc = null;
      if (pending) {
        api.patchProject(pending.id, { description: pending.html })
          .catch((e) => console.error('[patchProject description]', e));
      }
    }, 600);
  }

  function open(id) {
    if (openId && openId !== id) { flushDescription(); dom?.flushPages?.(); }
    openId = id;
    render();
  }

  function close() {
    flushDescription();
    dom?.flushPages?.();
    openId = null;
    document.body.classList.remove('project-overlay-open');
    render();
  }

  function isOpen() { return !!openId; }
  function getOpenId() { return openId; }

  function taskCommentCount(t) {
    return (t.comments || []).length;
  }

  function countProjectTaskComments(project) {
    return getData().tasks.filter((t) => t.projectId === project.id && taskCommentCount(t) > 0).length;
  }

  function updateTaskCommentButton(row, t) {
    const btn = row.querySelector('.c-btn');
    if (!btn) return;
    const count = taskCommentCount(t);
    btn.classList.toggle('has-comments', count > 0);
    btn.innerHTML = iconSvg('message-square', 'icon-comments button-icon') + `<span class="c-count">${count || ''}</span>`;
    btn.title = tr('Kommentare');
  }

  function insertTaskCommentsPanel(row, t) {
    const old = row.nextElementSibling;
    if (old && old.classList && old.classList.contains('mini-comments')) old.remove();
    const panel = document.createElement('div');
    panel.className = 'mini-comments';
    panel.dataset.for = t.id;
    row.after(panel);
    const renderPanel = () => {
      const cs = t.comments || [];
      panel.innerHTML = `<div class="mc-list"></div><div class="mc-input-row"><input placeholder="${tr('Kommentar schreiben … (Enter)')}" /><button title="${tr('Kommentar hinzufügen')}">+</button></div>`;
      const list = panel.querySelector('.mc-list');
      if (!cs.length) list.innerHTML = `<div class="c-empty">${tr('Noch keine Kommentare')}</div>`;
      for (const co of cs) {
        const item = document.createElement('div');
        item.className = 'mc-item';
        const text = document.createElement('span'); text.className = 't'; text.textContent = co.text;
        const stamp = document.createElement('span'); stamp.className = 'stamp'; stamp.textContent = fmtTime(co.createdAt);
        const edit = document.createElement('button'); edit.className = 'comment-edit-btn'; edit.title = tr('Kommentar bearbeiten'); edit.innerHTML = iconSvg('pencil-line', 'button-icon');
        edit.onmousedown = (e) => e.preventDefault();
        edit.onclick = (e) => { e.preventDefault(); startCommentEdit({ item, comment: co, textEl: text, rerender: renderPanel }); };
        const del = document.createElement('button'); del.className = 'comment-delete-btn'; del.title = tr('Kommentar löschen'); del.innerHTML = iconSvg('trash-2', 'button-icon');
        del.onmousedown = (e) => e.preventDefault();
        del.onclick = (e) => {
          e.preventDefault();
          t.comments = (t.comments || []).filter((x) => x.id !== co.id);
          api.deleteComment(co.id).catch((err) => console.error('[deleteComment]', err));
          renderPanel();
          updateTaskCommentButton(row, t);
        };
        item.append(text, stamp, edit, del);
        list.appendChild(item);
      }
      const input = panel.querySelector('input');
      const add = () => {
        const text = input.value.trim();
        if (!text) return;
        input.value = '';
        addComment(t, text);
        renderPanel();
        updateTaskCommentButton(row, t);
      };
      input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
      panel.querySelector('.mc-input-row button').onclick = add;
      panel.addEventListener('mousedown', (e) => e.stopPropagation());
      panel.onclick = (e) => e.stopPropagation();
    };
    renderPanel();
    return panel;
  }

  function openOwnerMenu(trigger, task, canTransfer) {
    document.querySelector('.project-owner-menu')?.remove();
    const project = projectById(task.projectId);
    if (!project) return;
    const menu = document.createElement('div');
    menu.className = 'field-menu project-owner-menu';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', tr('Eigentümer'));
    const members = project.members || [];
    menu.innerHTML = members.map((m) => {
      const selected = m.id === task.ownerId;
      return `<button type="button" class="field-option${selected ? ' selected' : ''}" role="option" aria-selected="${selected}" data-owner="${m.id}"${!canTransfer ? ' disabled aria-disabled="true"' : ''}><span class="field-check">${selected ? '✓' : ''}</span><span class="field-option-label">${m.displayName || m.username}</span></button>`;
    }).join('');
    document.body.appendChild(menu);
    const r = trigger.getBoundingClientRect();
    menu.style.position = 'fixed';
    menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 220))}px`;
    menu.style.top = `${Math.min(window.innerHeight - 8, r.bottom + 4)}px`;
    menu.style.minWidth = `${Math.max(170, r.width)}px`;
    trigger.setAttribute('aria-expanded', 'true');
    const close = () => {
      menu.remove();
      trigger.setAttribute('aria-expanded', 'false');
      document.removeEventListener('mousedown', outside, true);
    };
    const outside = (e) => { if (!menu.contains(e.target) && !trigger.contains(e.target)) close(); };
    document.addEventListener('mousedown', outside, true);
    menu.onkeydown = (e) => {
      const buttons = [...menu.querySelectorAll('.field-option:not(:disabled)')];
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); trigger.focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const i = buttons.indexOf(document.activeElement);
        const next = e.key === 'ArrowDown' ? Math.min(buttons.length - 1, i + 1) : Math.max(0, i - 1);
        buttons[next]?.focus();
      }
    };
    menu.querySelectorAll('.field-option').forEach((btn) => {
      btn.onclick = () => {
        if (!canTransfer || btn.disabled) return;
        const member = members.find((m) => m.id === btn.dataset.owner);
        if (!member) return;
        task.ownerId = member.id;
        task.ownerName = member.displayName || member.username;
        patchTaskRemote(task.id, { ownerId: member.id });
        close();
        render();
      };
    });
    menu.querySelector('.field-option[aria-selected="true"]:not(:disabled)')?.focus();
  }

  function makeProjectMiniRow(t, groupKey, canTransfer, project) {
    const row = document.createElement('div');
    row.className = 'mini-task today-task project-mini-task';
    row.classList.toggle('done', !!t.done);
    row.dataset.taskId = t.id;
    row.classList.add(`is-${groupKey}`);
    if (groupKey === 'done') row.classList.add('is-done');
    const due = dueBadge(t, { compact: true });
    const listName = LISTS.find((l) => l.id === t.list)?.name || t.list;
    const stamp = `<span class="stamp">in ${listName}</span>`;
    const subs = subBadge(t);
    const cCount = taskCommentCount(t);
    const ownerName = t.ownerName || t.ownerId || '';
    const ownerMember = (project.members || []).find((m) => m.id === t.ownerId);
    const ownerRole = ownerMember?.role || 'editor';
    row.innerHTML = `<div class="check" title="${tr('Erledigt')}"></div><span class="prio ${prioClass(t.priority)}">P${t.priority || 5}</span><button type="button" class="project-task-owner" data-role="${ownerRole}" aria-haspopup="listbox" aria-expanded="false" title="${tr('Eigentümer')}: ${ownerName}">${iconSvg('user-round')}<span class="project-task-owner-name"></span></button><span class="t"></span>${stamp}${subs}${due.html}<button class="c-btn${cCount ? ' has-comments' : ''}" title="${tr('Kommentare')}" aria-label="${tr('Kommentare')}">${iconSvg('message-square', 'icon-comments button-icon')}<span class="c-count">${cCount || ''}</span></button>`;
    row.querySelector('.t').textContent = t.title || tr('(ohne Titel)');
    row.querySelector('.project-task-owner-name').textContent = ownerName;
    const ownerBtn = row.querySelector('.project-task-owner');
    ownerBtn.onclick = (e) => {
      e.stopPropagation();
      openOwnerMenu(ownerBtn, t, canTransfer);
    };
    row.querySelector('.check').onclick = (e) => {
      // Never let a checkbox click fall through to the task row.
      e.stopPropagation();
      const canComplete = project.role !== 'viewer' || t.owned;
      if (!canComplete) return;
      if (t.done) reopenTask(t); else completeTask(t);
      render();
    };
    row.querySelector('.c-btn').onclick = (e) => {
      e.stopPropagation();
      const old = row.nextElementSibling;
      if (old && old.classList && old.classList.contains('mini-comments')) { old.remove(); return; }
      insertTaskCommentsPanel(row, t);
    };
    row.onclick = () => openTask(t.id);
    return row;
  }

  function renderTasksInto(box, project) {
    box.innerHTML = '';
    const today = todayStr();
    const projectTasks = getData().tasks.filter((t) => t.projectId === project.id);
    const open = projectTasks.filter((t) => !t.done && t.list !== 'done');
    const done = projectTasks.filter((t) => t.done || t.list === 'done');
    const isOverdue = (t) => !!t.due && t.due < today;
    const isDueToday = (t) => !!t.due && t.due === today;
    const groups = [
      { key: 'overdue', label: tr('ÜBERFÄLLIG'), dot: 'danger', tasks: open.filter(isOverdue) },
      { key: 'due', label: tr('HEUTE FÄLLIG'), dot: 'warn', tasks: open.filter(isDueToday) },
      { key: 'working', label: tr('IN ARBEIT'), dot: 'working', tasks: open.filter((t) => t.list === 'working' && !isOverdue(t) && !isDueToday(t)) },
      { key: 'open', label: tr('Offen'), dot: 'accent', tasks: open.filter((t) => t.list !== 'working' && !isOverdue(t) && !isDueToday(t)) },
      { key: 'done', label: tr('ERLEDIGT'), dot: 'done', tasks: done },
    ];
    const canTransfer = project.role === 'owner' || project.role === 'editor';
    for (const g of groups) {
      if (!g.tasks.length) continue;
      const group = document.createElement('div');
      group.className = 'today-group project-task-group';
      group.dataset.group = g.key;
      group.innerHTML = `<div class="today-group-head"><span class="today-dot ${g.dot}"></span>${g.label}<span class="today-count">${g.tasks.length}</span></div>`;
      const sorted = sortTasks(g.tasks, g.key === 'done' ? 'done' : 'inbox');
      for (const t of sorted) {
        const row = makeProjectMiniRow(t, g.key, canTransfer, project);
        group.appendChild(row);
        if (showAllTaskComments && taskCommentCount(t) > 0) insertTaskCommentsPanel(row, t);
      }
      box.appendChild(group);
    }
    if (!projectTasks.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.style.padding = '20px 0';
      empty.textContent = tr('Noch keine Aufgaben in diesem Projekt.');
      box.appendChild(empty);
    }
  }

  function buildProjectComments(c, projectId) {
    c.innerHTML = `
      <h3 id="project-comments-toggle" title="${tr('Ein-/Ausklappen')}">${iconSvg('message-square', 'icon-comments section-icon')}${tr('Kommentare')} <span class="kcount" id="project-comments-count">(0)</span><span class="c-caret">▾</span></h3>
      <div class="c-body">
        <div class="c-list" id="project-comments-list"></div>
        <div class="c-input-row">
          <input id="project-comments-input" placeholder="${tr('Kommentar schreiben … (Enter)')}" />
          <button id="project-comments-add" title="${tr('Kommentar hinzufügen')}">+</button>
        </div>
      </div>`;
    const render = () => {
      const list = c.querySelector('#project-comments-list');
      if (!list) return;
      const project = projectById(projectId);
      const comments = (project && project.comments) || [];
      const count = c.querySelector('#project-comments-count');
      if (count) count.textContent = `(${comments.length})`;
      list.innerHTML = '';
      if (!comments.length) {
        list.innerHTML = `<div class="c-empty">${tr('Noch keine Kommentare')}</div>`;
        return;
      }
      for (const co of comments) {
        const item = document.createElement('div');
        item.className = 'c-item';
        const text = document.createElement('span');
        text.className = 'c-text';
        text.textContent = co.text;
        const stamp = document.createElement('span');
        stamp.className = 'stamp';
        stamp.textContent = fmtTime(co.createdAt);
        const edit = document.createElement('button');
        edit.className = 'comment-edit-btn';
        edit.title = tr('Kommentar bearbeiten');
        edit.innerHTML = iconSvg('pencil-line', 'button-icon');
        edit.onmousedown = (e) => e.preventDefault();
        edit.onclick = (e) => {
          e.preventDefault();
          startCommentEdit({ item, comment: co, textEl: text, rerender: render, update: api.updateProjectComment });
        };
        const del = document.createElement('button');
        del.className = 'mini-x';
        del.title = tr('Kommentar löschen');
        del.textContent = '✕';
        del.onclick = () => {
          const project = projectById(projectId);
          if (project) project.comments = (project.comments || []).filter((x) => x.id !== co.id);
          api.deleteProjectComment(co.id).catch((e) => console.error('[deleteProjectComment]', e));
          render();
        };
        item.append(text, stamp, edit, del);
        list.appendChild(item);
      }
    };
    const add = async () => {
      const input = c.querySelector('#project-comments-input');
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      try {
        const comment = await api.addProjectComment(projectId, { text });
        const project = projectById(projectId);
        if (project) project.comments = [...(project.comments || []), comment];
        render();
      } catch (e) {
        console.error('[addProjectComment]', e);
        input.value = text;
      }
    };
    c.querySelector('#project-comments-add').onclick = add;
    c.querySelector('#project-comments-input').onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); add(); }
    };
    c.querySelector('#project-comments-toggle').onclick = () => c.classList.toggle('collapsed');
    c._renderComments = render;
    render();
  }

  const PROJECT_HISTORY_LABELS = {
    name: 'Name',
    color: 'Farbe',
    icon: 'Icon',
    description: 'Beschreibung',
    pages: 'Seiten',
    status: 'Status',
    sortOrder: 'Reihenfolge',
    created: 'Erstellt',
    deleted: 'Gelöscht',
  };

  function projectHistoryValue(key, value) {
    if (value === null || value === undefined || value === '') return '—';
    if (key === 'status') return tr(value === 'completed' ? 'abgeschlossen' : value === 'archived' ? 'archiviert' : 'aktiv');
    return String(value);
  }

  function buildProjectHistory(c, projectId) {
    c.innerHTML = `
      <h3 id="project-history-toggle" title="${tr('Änderungshistorie ein-/ausklappen')}">${iconSvg('history', 'icon-history section-icon')}${tr('Verlauf')} <span class="kcount" id="project-history-count">(0)</span><span class="c-caret">▾</span></h3>
      <div class="c-body">
        <div class="h-list" id="project-history-list"><div class="c-empty">${tr('Zum Laden aufklappen …')}</div></div>
      </div>`;
    let loaded = false;
    const refresh = async () => {
      const list = c.querySelector('#project-history-list');
      if (!list) return;
      list.innerHTML = `<div class="c-empty">${tr('Lade Verlauf …')}</div>`;
      try {
        const { history } = await api.getProjectHistory(projectId);
        loaded = true;
        const count = c.querySelector('#project-history-count');
        if (count) count.textContent = `(${history.length})`;
        list.innerHTML = '';
        if (!history.length) {
          list.innerHTML = `<div class="c-empty">${tr('Noch keine Änderungen protokolliert')}</div>`;
          return;
        }
        for (const entry of history) {
          const item = document.createElement('div');
          item.className = 'h-item';
          const head = document.createElement('div');
          head.className = 'h-head';
          const meta = document.createElement('span');
          meta.className = 'h-meta';
          meta.textContent = `#${entry.rev} · ${fmtTime(entry.changedAt)} · ${entry.actor}`;
          head.appendChild(meta);
          item.appendChild(head);
          const changesBox = document.createElement('div');
          changesBox.className = 'h-changes';
          for (const [key, delta] of Object.entries(entry.changes || {})) {
            const row = document.createElement('div');
            row.className = 'h-change-row';
            const label = document.createElement('b');
            label.textContent = tr(PROJECT_HISTORY_LABELS[key] || key) + ': ';
            row.appendChild(label);
            if (key === 'description') {
              row.appendChild(buildTextDiffEl(delta.old, delta.new));
            } else if (key === 'pages') {
              const fmtPages = (value) => (Array.isArray(value) && value.length
                ? value.map((p) => p.title || tr('Ohne Titel')).join(', ')
                : '—');
              const value = document.createElement('span');
              value.textContent = `${fmtPages(delta.old)} → ${fmtPages(delta.new)}`;
              row.appendChild(value);
            } else if (key === 'created' || key === 'deleted') {
              const value = document.createElement('span');
              value.textContent = String((key === 'created' ? delta.new : delta.old) || '');
              row.appendChild(value);
            } else {
              const value = document.createElement('span');
              value.textContent = `${projectHistoryValue(key, delta.old)} → ${projectHistoryValue(key, delta.new)}`;
              row.appendChild(value);
            }
            changesBox.appendChild(row);
          }
          item.appendChild(changesBox);
          list.appendChild(item);
        }
      } catch (err) {
        list.innerHTML = `<div class="c-empty">${tr('Fehler: {message}', { message: i18n.errorMessage(err) })}</div>`;
      }
    };
    c.querySelector('#project-history-toggle').onclick = () => {
      const collapsed = c.classList.toggle('collapsed');
      if (!collapsed && !loaded) refresh();
    };
    c._refreshHistory = refresh;
  }

  async function openShareDialog(project) {
    const id = project.id;
    const bd = document.createElement('div');
    bd.className = 'confirm-backdrop project-share-backdrop';
    bd.innerHTML = `
      <div class="confirm-box project-share-box">
        <div class="project-create-title">${tr('Projekt teilen')}</div>
        <div class="project-share-members"></div>
        <div class="project-share-add">
          <select data-testid="project-share-user" aria-label="${tr('Benutzer')}">
            <option value="">${tr('Benutzer auswählen …')}</option>
          </select>
          <select data-testid="project-share-role" aria-label="${tr('Rolle')}">
            <option value="editor">${tr('Editor')}</option>
            <option value="viewer">${tr('Viewer')}</option>
            <option value="owner">${tr('Owner')}</option>
          </select>
          <button type="button" data-testid="project-share-submit">${tr('Hinzufügen')}</button>
        </div>
        <div class="project-create-error" data-testid="project-share-error" hidden></div>
        <div class="confirm-btns"><button type="button" class="c-no">${tr('Schließen')}</button></div>
      </div>`;
    document.body.appendChild(bd);
    const error = bd.querySelector('[data-testid="project-share-error"]');
    const renderMembers = (p) => {
      const box = bd.querySelector('.project-share-members');
      box.innerHTML = '';
      for (const m of p.members || []) {
        const row = document.createElement('div');
        row.className = 'project-share-row';
        const name = document.createElement('span');
        name.className = 'project-share-name';
        name.textContent = m.displayName || m.username;
        const role = document.createElement('select');
        role.innerHTML = ['owner', 'editor', 'viewer'].map((r) => `<option value="${r}"${r === m.role ? ' selected' : ''}>${tr(r === 'owner' ? 'Owner' : r === 'editor' ? 'Editor' : 'Viewer')}</option>`).join('');
        role.onchange = async () => {
          try {
            await api.updateProjectMember(id, m.id, role.value);
            await loadAllData(); render();
            renderMembers(projectById(id));
          } catch (e) { error.textContent = e.message || tr('Rolle konnte nicht geändert werden.'); error.hidden = false; }
        };
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'mini-x'; del.title = tr('Mitglied entfernen'); del.textContent = '✕';
        del.onclick = async () => {
          try {
            await api.removeProjectMember(id, m.id);
            await loadAllData(); render();
            renderMembers(projectById(id));
          } catch (e) { error.textContent = e.message || tr('Mitglied konnte nicht entfernt werden.'); error.hidden = false; }
        };
        row.append(name, role, del);
        box.appendChild(row);
      }
    };
    renderMembers(projectById(id) || project);
    const userSelect = bd.querySelector('[data-testid="project-share-user"]');
    const loadCandidates = async () => {
      try {
        const { candidates } = await api.listProjectShareCandidates(id);
        const current = userSelect.value;
        userSelect.innerHTML = `<option value="">${tr('Benutzer auswählen …')}</option>` +
          candidates.map((u) => `<option value="${u.username}">${u.displayName} (@${u.username})</option>`).join('');
        if (candidates.some((u) => u.username === current)) userSelect.value = current;
      } catch (e) {
        error.textContent = e.message || tr('Benutzer konnten nicht geladen werden.'); error.hidden = false;
      }
    };
    loadCandidates();
    const close = () => bd.remove();
    bd.querySelector('.c-no').onclick = close;
    bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });
    bd.querySelector('[data-testid="project-share-submit"]').onclick = async () => {
      const username = bd.querySelector('[data-testid="project-share-user"]').value;
      const role = bd.querySelector('[data-testid="project-share-role"]').value;
      if (!username) return;
      try {
        await api.addProjectMember(id, { username, role });
        await loadAllData(); render();
        renderMembers(projectById(id));
        await loadCandidates();
        error.hidden = true;
      } catch (e) { error.textContent = e.message || tr('Mitglied konnte nicht hinzugefügt werden.'); error.hidden = false; }
    };
    userSelect.focus();
  }


  function descSummaryText(project, activePageId) {
    const pages = project.pages || [];
    if (pages.length) {
      const active = pages.find((p) => p.id === activePageId) || pages[0];
      return `${active?.title || tr('Ohne Titel')} · ${tr('{count} Seiten', { count: pages.length })}`;
    }
    return plainText(project.description)
      ? plainText(project.description).slice(0, 150)
      : tr('Keine Beschreibung');
  }

  function sync(project) {
    const els = dom.els;
    const counts = projectCounts(project.id);
    const pct = counts.total ? Math.round((counts.done / counts.total) * 100) : 0;
    if (document.activeElement !== els.title) els.title.value = project.name;
    els.bar.style.width = `${pct}%`;
    els.progress.setAttribute('aria-valuenow', String(pct));
    els.metaText.textContent = tr('{done} von {total} erledigt', { done: counts.done, total: counts.total });
    els.taskCount.textContent = String(counts.total);
    const commentTasks = countProjectTaskComments(project);
    els.taskCommentsCount.textContent = commentTasks ? String(commentTasks) : '';
    els.taskCommentsToggle.classList.toggle('active', showAllTaskComments);
    els.taskCommentsToggle.classList.toggle('empty', commentTasks === 0);
    els.taskCommentsToggle.setAttribute('aria-pressed', String(showAllTaskComments));
    els.tasksCard.classList.toggle('collapsed', tasksCollapsed);
    els.tasksHead.setAttribute('aria-expanded', String(!tasksCollapsed));
    if (els.membersHost) {
      els.membersHost.innerHTML = membersPanel(project);
      els.bindMembersPanel?.();
    }
    dom?.syncDescription?.(project);
    els.descPreview.textContent = descSummaryText(project, dom?.getActivePageId?.());
    els.descCard.classList.toggle('collapsed', descCollapsed);
    els.descToggle.setAttribute('aria-expanded', String(!descCollapsed));
    els.completeBtn.disabled = counts.open > 0 || project.status !== 'active';
    els.reopenBtn.hidden = project.status === 'active';
    els.archiveBtn.hidden = project.status === 'archived';
    renderTasksInto(els.tasksBox, project);
    if (els.comments && !els.comments.contains(document.activeElement)) els.comments._renderComments?.();
  }

  function build(project) {
    const root = document.createElement('div');
    root.id = 'project-overlay-root';
    root.className = 'overlay-backdrop project-backdrop' + (project.role === 'viewer' ? ' project-read-only' : '');
    root.innerHTML = `
      <div class="overlay-card project-overlay-card" data-testid="project-overlay" role="dialog" aria-modal="true" aria-label="${tr('Projekt')}">
        <div class="overlay-head project-head">
          <div class="project-title-block">
            <div class="project-title-pill field-pill">
              <span class="project-title-folder">${iconSvg('folder')}</span>
              <span class="field-label">${tr('Titel')}</span>
              <input class="project-title-input" data-testid="project-title" value="" aria-label="${tr('Projektname')}" />
            </div>
          </div>
          <div class="project-members-host" data-el="membersHost">${membersPanel(project)}</div>
          <button type="button" class="btn project-complete-btn" data-testid="project-complete">${iconSvg('check', 'button-icon')} ${tr('Abschließen')}</button>
          <button type="button" class="btn" data-testid="project-reopen" hidden>${tr('Wieder öffnen')}</button>
          <details class="project-more">
            <summary title="${tr('Mehr')}" aria-label="${tr('Mehr')}">⋯</summary>
            <div class="project-more-menu">
              ${project.role === 'owner' ? `<button type="button" class="project-share-btn" data-testid="project-share">${tr('Teilen')}</button>` : ''}
              <button type="button" class="project-archive-btn" data-testid="project-archive">${tr('Archivieren')}</button>
              <button type="button" class="danger-btn" data-testid="project-delete">${tr('Löschen')}</button>
            </div>
          </details>
          <button type="button" class="back-btn" data-testid="project-close" title="${tr('Schließen (Esc)')}">✕ ${tr('Schließen')}</button>
        </div>
        <div class="project-scroll">
          <section class="project-desc-card" data-el="descCard">
            <div class="project-desc-head">
              <button type="button" class="project-desc-toggle" data-el="descToggle" aria-expanded="true">
                <span class="project-desc-caret">▾</span>
                <span class="project-desc-title">${tr('Beschreibung')}</span>
                <span class="project-desc-preview" data-el="descPreview"></span>
              </button>
              <button type="button" class="project-desc-max" data-el="descMax" title="${tr('Beschreibung maximieren')}" aria-label="${tr('Beschreibung maximieren')}">${iconSvg('maximize-2')}</button>
            </div>
            <div class="project-desc-body" data-testid="project-description"></div>
          </section>
          <section class="day-card dc-work project-tasks" data-el="tasksCard">
            <div class="day-card-head" data-el="tasksHead" role="button" tabindex="0">
              <span class="dc-chev" aria-hidden="true">▾</span>
              <h3>${iconSvg('wrench', 'icon-working section-icon')}${tr('AUFGABEN')}</h3>
              <span class="project-task-progress">
                <span class="project-progress project-progress-sm" data-el="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="${tr('Fortschritt')}">
                  <span class="project-progress-bar" data-el="bar"></span>
                </span>
                <span class="project-meta" data-el="metaText"></span>
              </span>
              <span class="dc-spacer"></span>
              <button type="button" class="pill comments-toggle" data-el="taskCommentsToggle" aria-pressed="false" title="${tr('Alle Kommentare ein-/ausblenden')}">${iconSvg('message-square', 'icon-comments button-icon')} ${tr('Kommentare')}<span class="comments-toggle-count" data-el="taskCommentsCount"></span></button>
              <span class="dc-count" data-el="taskCount"></span>
              <button type="button" class="project-desc-max project-tasks-max" data-el="tasksMax" title="${tr('Aufgaben maximieren')}" aria-label="${tr('Aufgaben maximieren')}">${iconSvg('maximize-2')}</button>
            </div>
            <div class="day-card-body">
              <div class="project-add-row">
                <input data-testid="project-quick-add" placeholder="${tr('Neue Aufgabe in diesem Projekt … (Enter)')}" autocomplete="off" spellcheck="false" />
                <div class="add-picker project-existing-picker" data-el="existingPicker">
                  <button type="button" class="add-toggle" data-el="existingToggle">${tr('+ Bestehende Aufgabe hinzufügen …')}</button>
                  <div class="add-panel" data-el="existingPanel" style="display:none">
                    <input data-el="existingSearch" placeholder="${tr('Suchen …')}" autocomplete="off" spellcheck="false" />
                    <div data-el="existingGroups"></div>
                  </div>
                </div>
              </div>
              <div data-el="tasksBox"></div>
            </div>
          </section>
          <div class="comments-block overlay-comments collapsed" data-el="comments"></div>
          <div class="comments-block overlay-history collapsed" data-el="history"></div>
        </div>
      </div>`;
    document.body.appendChild(root);

    const q = (sel) => root.querySelector(sel);
    const els = {
      titleBlock: q('.project-title-block'),
      title: q('[data-testid="project-title"]'),
      completeBtn: q('[data-testid="project-complete"]'),
      reopenBtn: q('[data-testid="project-reopen"]'),
      archiveBtn: q('[data-testid="project-archive"]'),
      progress: q('[data-el="progress"]'),
      bar: q('[data-el="bar"]'),
      metaText: q('[data-el="metaText"]'),
      taskCount: q('[data-el="taskCount"]'),
      tasksCard: q('[data-el="tasksCard"]'),
      tasksHead: q('[data-el="tasksHead"]'),
      tasksMax: q('[data-el="tasksMax"]'),
      membersHost: q('[data-el="membersHost"]'),
      taskCommentsToggle: q('[data-el="taskCommentsToggle"]'),
      taskCommentsCount: q('[data-el="taskCommentsCount"]'),
      descCard: q('[data-el="descCard"]'),
      descToggle: q('[data-el="descToggle"]'),
      descMax: q('[data-el="descMax"]'),
      descPreview: q('[data-el="descPreview"]'),
      descAddPage: null,
      tasksBox: q('[data-el="tasksBox"]'),
      comments: q('[data-el="comments"]'),
      history: q('[data-el="history"]'),
    };
    els.title.value = project.name;
    descCollapsed = !plainText(project.description) && !(project.pages || []).length;

    root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
    q('[data-testid="project-close"]').onclick = () => close();

    // Description can collapse to a short preview, like the HEUTE cards.
    els.descToggle.onclick = () => {
      descCollapsed = !descCollapsed;
      els.descCard.classList.toggle('collapsed', descCollapsed);
      els.descToggle.setAttribute('aria-expanded', String(!descCollapsed));
      updateDescSizeClass();
      if (!descCollapsed) els.descCard.querySelector('.editor')?.focus();
      else els.descToggle.focus();
    };
    els.descMax.onclick = (e) => {
      e.stopPropagation();
      descCollapsed = false;
      els.descCard.classList.remove('collapsed');
      els.descToggle.setAttribute('aria-expanded', 'true');
      const maximized = els.descCard.classList.toggle('maximized');
      const label = maximized ? tr('Beschreibung verkleinern') : tr('Beschreibung maximieren');
      els.descMax.innerHTML = iconSvg(maximized ? 'minimize-2' : 'maximize-2');
      els.descMax.title = label;
      els.descMax.setAttribute('aria-label', label);
      if (maximized) els.descCard.querySelector('.editor')?.focus();
    };

    const toggleTasks = () => {
      tasksCollapsed = !tasksCollapsed;
      els.tasksCard.classList.toggle('collapsed', tasksCollapsed);
      els.tasksHead.setAttribute('aria-expanded', String(!tasksCollapsed));
    };
    els.tasksHead.onclick = toggleTasks;
    els.tasksHead.onkeydown = (e) => {
      if (e.target !== els.tasksHead) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleTasks(); }
    };
    els.tasksMax.onclick = (e) => {
      e.stopPropagation();
      if (tasksCollapsed) {
        tasksCollapsed = false;
        els.tasksCard.classList.remove('collapsed');
        els.tasksHead.setAttribute('aria-expanded', 'true');
      }
      const maximized = els.tasksCard.classList.toggle('maximized');
      const label = maximized ? tr('Aufgaben verkleinern') : tr('Aufgaben maximieren');
      els.tasksMax.innerHTML = iconSvg(maximized ? 'minimize-2' : 'maximize-2');
      els.tasksMax.title = label;
      els.tasksMax.setAttribute('aria-label', label);
    };
    els.taskCommentsToggle.onclick = (e) => {
      e.stopPropagation();
      showAllTaskComments = !showAllTaskComments;
      render();
    };

    // Title editing (commit on Enter/blur, like tag rename)
    let titleCommitted = false;
    const commitTitle = () => {
      if (titleCommitted) return;
      titleCommitted = true;
      const p = projectById(openId);
      const name = els.title.value.trim();
      if (!p || !name || name === p.name) { if (p) els.title.value = p.name; return; }
      api.patchProject(p.id, { name }).then(refresh).catch((e) => { console.error('[patchProject]', e); refresh(); });
    };
    els.title.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); els.title.blur(); }
      if (e.key === 'Escape') { const p = projectById(openId); if (p) els.title.value = p.name; els.title.blur(); }
    };
    els.title.onblur = () => { titleCommitted = false; commitTitle(); };

    // Guarded transitions (server re-checks; 409 refreshes the hint/counts)
    els.completeBtn.onclick = () => {
      api.completeProject(openId).then(refresh).catch((e) => { console.error('[completeProject]', e); refresh(); });
    };
    els.reopenBtn.addEventListener('click', () => {
      api.reopenProject(openId).then(refresh).catch((e) => console.error('[reopenProject]', e));
    });
    els.archiveBtn.addEventListener('click', () => {
      api.archiveProject(openId).then(refresh).catch((e) => console.error('[archiveProject]', e));
    });
    q('[data-testid="project-share"]')?.addEventListener('click', () => openShareDialog(projectById(openId)));
    els.bindMembersPanel = () => {
      const panel = els.membersHost?.querySelector('[data-el="membersPanel"]');
      panel?.addEventListener('click', () => {
        if (projectById(openId)?.role === 'owner') openShareDialog(projectById(openId));
      });
      panel?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (projectById(openId)?.role === 'owner') openShareDialog(projectById(openId));
        }
      });
    };
    els.bindMembersPanel();
    q('[data-testid="project-delete"]').onclick = () => {
      const p = projectById(openId);
      if (!p) return;
      const counts = projectCounts(p.id);
      askConfirm(
        tr('Projekt „{name}“ wirklich löschen? {count} Aufgabe(n) werden vom Projekt abgelöst.', { name: p.name, count: counts.total }),
        () => {
          const id = p.id;
          api.deleteProject(id)
            .then(async () => {
              openId = null;
              setView({ type: 'projects' });
              await loadAllData();
              render();
            })
            .catch((e) => console.error('[deleteProject]', e));
        },
        tr('Löschen'),
      );
    };

    // Optional description pages: without pages the editor is exactly the
    // single rich-text field from before. With pages, a re-usable tab widget
    // replaces it (owner writes; editors/viewers read).
    let descMode = null;
    let pagesEditor = null;

    function updateDescSizeClass() {
      if (!els.descCard || els.descCard.classList.contains('collapsed')) {
        els.descCard?.classList.remove('is-long');
        return;
      }
      const sc = q('.project-scroll');
      const host = q('[data-testid="project-description"]');
      if (!sc || !host) return;
      const editorEl = host.querySelector('.pages-editor .editor') || host.querySelector('.editor');
      if (!editorEl) return;
      const headH = els.descCard.querySelector('.project-desc-head')?.offsetHeight || 0;
      const titleEl = host.querySelector('.pages-title');
      const toolbarEl = host.querySelector('.pages-editor .toolbar') || host.querySelector('.toolbar');
      const natural = headH + (titleEl?.offsetHeight || 0) + (toolbarEl?.offsetHeight || 0) + editorEl.scrollHeight + 2;
      els.descCard.classList.toggle('is-long', natural > sc.clientHeight * 0.5);
    }

    async function onDescAddPageClick(e) {
      e.stopPropagation();
      const btn = e.currentTarget;
      const p = projectById(openId);
      if (!p || p.role !== 'owner' || descMode !== 'single') return;
      btn.disabled = true;
      try {
        const page = await api.createProjectPage(p.id, { title: tr('Neue Seite'), content: '' });
        const cur = projectById(openId);
        if (!cur) return;
        cur.pages = [...(cur.pages || []), page];
        mountDescription(cur);
        sync(cur);
        requestAnimationFrame(() => pagesEditor?.focusTitle());
      } catch (err) {
        console.error('[createProjectPage]', err);
      } finally {
        btn.disabled = false;
      }
    }

    function mountDescription(project) {
      const host = q('[data-testid="project-description"]');
      const pages = project.pages || [];
      const mode = pages.length ? 'pages' : 'single';
      const canWrite = project.role === 'owner';
      if (mode === descMode) {
        if (els.descAddPage) els.descAddPage.hidden = !(canWrite && mode === 'single');
        if (mode === 'pages' && pagesEditor) pagesEditor.setPages(pages);
        return;
      }
      descMode = mode;
      flushDescription();
      host.innerHTML = '';
      els.descAddPage = null;
      if (mode === 'single') {
        pagesEditor = null;
        const editor = buildEditor(
          host,
          () => projectById(openId)?.description || '',
          (html) => {
            const p = projectById(openId);
            if (!p) return;
            p.description = html;
            els.descPreview.textContent = plainText(html).slice(0, 150) || tr('Keine Beschreibung');
            updateDescSizeClass();
            scheduleDescription(p.id, html);
          },
          { getProjectId: () => openId, readOnly: !canWrite },
        );
        editor.element.addEventListener('blur', () => {
          const p = projectById(openId);
          if (!p || descMode !== 'single' || els.descCard.classList.contains('maximized')) return;
          if (!plainText(p.description || '') && !(p.pages || []).length) {
            descCollapsed = true;
            els.descCard.classList.add('collapsed');
            els.descCard.classList.remove('is-long');
            els.descToggle.setAttribute('aria-expanded', 'false');
          }
        });
        if (canWrite) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'project-desc-add-page';
          btn.dataset.testid = 'project-page-add';
          btn.title = tr('Beschreibung in Seiten aufteilen');
          btn.innerHTML = `${iconSvg('file-text', 'icon-accent button-icon')} ${tr('Seite')}`;
          btn.hidden = false;
          btn.onclick = onDescAddPageClick;
          const toolbar = host.querySelector('.toolbar');
          if (toolbar) toolbar.appendChild(btn);
          els.descAddPage = btn;
        }
      } else {
        descCollapsed = false;
        els.descCard.classList.remove('collapsed');
        els.descToggle.setAttribute('aria-expanded', 'true');
        pagesEditor = createPagesEditor({
          host,
          pages,
          readOnly: !canWrite,
          getProjectId: () => openId,
          onCreate: async () => {
            const page = await api.createProjectPage(openId, { title: tr('Neue Seite'), content: '' });
            const p = projectById(openId);
            if (p) p.pages = [...(p.pages || []), page];
            return page;
          },
          onSave: (id, patch) => api.updateProjectPage(id, patch),
          onReload: (id) => api.getProjectPage(id),
          onDelete: async (page) => {
            const p = projectById(openId);
            if (!p) return false;
            const remaining = (p.pages || []).filter((x) => x.id !== page.id);
            const last = remaining.length === 0;
            const name = page.title || tr('Ohne Titel');
            const msg = last
              ? tr('Seite „{name}“ löschen? Es ist die letzte Seite – danach erscheint wieder die Beschreibung als Einzeltext.', { name })
              : tr('Seite „{name}“ löschen?', { name });
            return new Promise((resolve) => {
              askConfirm(msg, async () => {
                try {
                  await api.deleteProjectPage(page.id);
                  const cur = projectById(openId);
                  if (cur) cur.pages = remaining;
                  if (!remaining.length) {
                    const target = cur || p;
                    mountDescription(target);
                    sync(target);
                  } else if (pagesEditor) {
                    pagesEditor.setPages(remaining);
                    if (cur) sync(cur);
                  }
                  resolve(true);
                } catch (err) {
                  console.error('[deleteProjectPage]', err);
                  resolve(false);
                }
              }, tr('Löschen'));
            });
          },
          onLocalChange: (pagesNow) => {
            const p = projectById(openId);
            if (p) p.pages = pagesNow;
            updateDescSizeClass();
          },
        });
      }
      updateDescSizeClass();
    }

    const descResizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (!root.isConnected) { descResizeObserver.disconnect(); return; }
          updateDescSizeClass();
        })
      : null;
    descResizeObserver?.observe(q('.project-scroll'));

    mountDescription(project);

    // Quick-add into this project (lands in INBOX, project pre-assigned).
    // Clear + keep focus after Enter; the project remains the active context.
    const addInput = q('[data-testid="project-quick-add"]');
    addInput.onkeydown = (e) => {
      if (e.key === 'Escape') return; // let the global Esc staircase close the project
      e.stopPropagation();
      if (e.key !== 'Enter') return;
      const title = addInput.value.trim();
      if (!title || !openId) return;
      const t = addTask(title, 'inbox');
      t.projectId = openId;
      patchTaskRemote(t.id, { projectId: openId });
      addInput.value = '';
      addInput.focus();
      render();
    };

    // Add an existing task to this project (HEUTE-style search picker).
    const existingPicker = q('[data-el="existingPicker"]');
    const existingToggle = q('[data-el="existingToggle"]');
    const existingPanel = q('[data-el="existingPanel"]');
    const existingSearch = q('[data-el="existingSearch"]');
    const existingGroups = q('[data-el="existingGroups"]');
    const pickerGroupOrder = ['working', 'inbox', 'backlog', 'waiting', 'done'];
    const renderExistingGroups = (query) => {
      const ql = String(query || '').trim().toLowerCase();
      existingGroups.innerHTML = '';
      for (const gid of pickerGroupOrder) {
        const meta = LISTS.find((l) => l.id === gid);
        if (!meta) continue;
        const tasks = getData().tasks
          .filter((t) => !t._draft && t.list === gid && !t.projectId)
          .filter((t) => !ql || (t.title || '').toLowerCase().includes(ql) || (t.tags || []).some((x) => x.toLowerCase().includes(ql)))
          .sort((a, b) => (Number(a.priority) || 5) - (Number(b.priority) || 5));
        if (!tasks.length) continue;
        const group = document.createElement('div');
        const open = ql ? true : gid === 'working';
        group.className = 'add-group' + (open ? ' open' : '');
        const head = document.createElement('div');
        head.className = 'add-group-head';
        head.innerHTML = `<span class="caret-mini">${open ? '▾' : '▸'}</span><span>${iconSvg(meta.icon, `icon-${meta.color} button-icon`)} ${meta.name}</span><span class="kcount">${tasks.length}</span>`;
        const list = document.createElement('div');
        list.className = 'add-group-list';
        list.style.display = open ? '' : 'none';
        for (const t of tasks) {
          const item = document.createElement('div');
          item.className = 'add-item';
          item.innerHTML = `<span class="t"></span><span class="prio">P${Number(t.priority) || 5}</span>`;
          item.querySelector('.t').textContent = t.title || tr('(ohne Titel)');
          item.onclick = () => {
            t.projectId = openId;
            patchTaskRemote(t.id, { projectId: openId });
            hideExistingPanel();
            existingSearch.value = '';
            render();
          };
          list.appendChild(item);
        }
        head.onclick = () => {
          const isOpen = group.classList.toggle('open');
          list.style.display = isOpen ? '' : 'none';
          head.querySelector('.caret-mini').textContent = isOpen ? '▾' : '▸';
          positionExistingPanel();
        };
        group.append(head, list);
        existingGroups.appendChild(group);
      }
      if (!existingGroups.children.length) {
        existingGroups.innerHTML = `<div class="add-empty">${tr('Keine Treffer')}</div>`;
      }
    };
    let pickerListeners = null;
    const detachPickerListeners = () => {
      if (pickerListeners) {
        pickerListeners.abort();
        pickerListeners = null;
      }
    };
    const positionExistingPanel = () => {
      if (existingPanel.style.display === 'none') return;
      const rect = existingToggle.getBoundingClientRect();
      const margin = 10;
      const gap = 6;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(360, Math.max(0, vw - margin * 2));
      existingPanel.style.width = `${width}px`;
      existingPanel.style.left = `${Math.min(Math.max(margin, rect.right - width), vw - margin - width)}px`;
      existingPanel.style.maxHeight = 'none';
      const naturalHeight = Math.ceil(existingPanel.getBoundingClientRect().height);
      const spaceBelow = vh - rect.bottom - gap - margin;
      const spaceAbove = rect.top - gap - margin;
      const maxViewportHeight = vh - margin * 2;
      const fitsViewport = naturalHeight <= maxViewportHeight;
      let openAbove = false;
      if (naturalHeight <= spaceBelow) openAbove = false;
      else if (naturalHeight <= spaceAbove) openAbove = true;
      else openAbove = spaceAbove > spaceBelow;
      if (fitsViewport) {
        const preferredTop = openAbove ? rect.top - gap - naturalHeight : rect.bottom + gap;
        const top = Math.min(Math.max(margin, preferredTop), vh - margin - naturalHeight);
        existingPanel.style.top = `${top}px`;
        existingPanel.style.bottom = 'auto';
        existingPanel.style.maxHeight = `${naturalHeight}px`;
      } else {
        const available = Math.max(80, openAbove ? spaceAbove : spaceBelow);
        existingPanel.style.maxHeight = `${Math.min(naturalHeight, available, maxViewportHeight)}px`;
        if (openAbove) {
          existingPanel.style.top = 'auto';
          existingPanel.style.bottom = `${vh - rect.top + gap}px`;
        } else {
          existingPanel.style.top = `${rect.bottom + gap}px`;
          existingPanel.style.bottom = 'auto';
        }
      }
      existingPanel.dataset.openAbove = openAbove ? '1' : '0';
    };
    const hideExistingPanel = () => {
      existingPanel.style.display = 'none';
      detachPickerListeners();
    };
    const showExistingPanel = () => {
      existingPanel.style.display = '';
      existingSearch.value = '';
      renderExistingGroups('');
      positionExistingPanel();
      existingSearch.focus({ preventScroll: true });
      requestAnimationFrame(positionExistingPanel);
      detachPickerListeners();
      const ac = new AbortController();
      pickerListeners = ac;
      window.addEventListener('resize', positionExistingPanel, { signal: ac.signal });
      document.addEventListener('scroll', (e) => {
        if (e.target !== existingPanel && !(e.target instanceof Node && existingPanel.contains(e.target))) {
          positionExistingPanel();
        }
      }, { capture: true, passive: true, signal: ac.signal });
      document.addEventListener('pointerdown', (e) => {
        if (!existingPanel.contains(e.target) && !existingToggle.contains(e.target)) hideExistingPanel();
      }, { capture: true, signal: ac.signal });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          hideExistingPanel();
          existingToggle.focus();
        }
      }, { capture: true, signal: ac.signal });
    };
    existingToggle.onclick = () => {
      if (existingPanel.style.display === 'none') showExistingPanel();
      else hideExistingPanel();
    };
    existingSearch.oninput = () => {
      renderExistingGroups(existingSearch.value);
      positionExistingPanel();
    };

    buildProjectComments(els.comments, project.id);
    buildProjectHistory(els.history, project.id);

    return {
      root,
      builtFor: project.id,
      els,
      flushPages: () => pagesEditor?.flush?.(),
      syncDescription: (p) => mountDescription(p),
      getActivePageId: () => pagesEditor?.getActiveId?.() || null,
    };
  }

  function renderProjectOverlay() {
    if (!openId) {
      document.body.classList.remove('project-overlay-open');
      if (dom) { dom.root.remove(); dom = null; }
      return;
    }
    const project = projectById(openId);
    if (!project) {
      document.body.classList.remove('project-overlay-open');
      if (dom) { dom.root.remove(); dom = null; }
      openId = null;
      return;
    }
    document.body.classList.add('project-overlay-open');
    // Same window already open? -> just synchronize (no flicker, editor keeps focus)
    if (dom && dom.builtFor === project.id && document.contains(dom.root)) {
      sync(project);
      return;
    }
    if (dom) dom.root.remove();
    dom = build(project);
    sync(project);
  }

  return { open, close, isOpen, getOpenId, renderProjectOverlay };
}
