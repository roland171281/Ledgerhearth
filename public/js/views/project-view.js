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

export { createProjectOverlay } from './project-overlay.js';
