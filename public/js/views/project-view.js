'use strict';

import { api } from '../core/api.js';
import { iconSvg } from '../core/icons.js';
import { tr, $ } from '../core/format.js';
import { askConfirm } from '../components/modals.js';
import { buildEditor } from '../components/rich-editor.js';
import { sortTasks } from '../core/sort.js';

/**
 * Projects list view (sidebar category "PROJEKTE"): all projects as rows.
 * Clicking a project opens it as a full-window overlay exactly like a task
 * (see createProjectOverlay below); clicking a task inside that overlay
 * opens the task window above it (smaller by the backdrop padding), and
 * closing the task returns to the still-open project window.
 */
export function createProjectsView({ getData, render, loadAllData, projectCounts, onOpenProject }) {
  function openCreateDialog() {
    document.querySelector('.project-create-backdrop')?.remove();
    const d = document.createElement('div');
    d.className = 'confirm-backdrop project-create-backdrop';
    d.innerHTML = `
      <div class="confirm-box project-create-box">
        <div class="project-create-title">${tr('Neues Projekt')}</div>
        <label class="project-create-label">${tr('Name')}
          <input data-testid="project-create-name" autocomplete="off" spellcheck="false" placeholder="${tr('Projektname …')}" />
        </label>
        <label class="project-create-label">${tr('Farbe')}
          <input type="color" data-testid="project-create-color" value="#5b8cff" />
        </label>
        <div class="project-create-error" data-testid="project-create-error" hidden></div>
        <div class="confirm-btns">
          <button type="button" class="c-no">${tr('Abbrechen')}</button>
          <button type="button" class="c-yes" data-testid="project-create-submit">${tr('Erstellen')}</button>
        </div>
      </div>`;
    document.body.appendChild(d);
    const nameInput = d.querySelector('[data-testid="project-create-name"]');
    const colorInput = d.querySelector('[data-testid="project-create-color"]');
    const errorEl = d.querySelector('.project-create-error');
    const close = () => d.remove();
    const submit = async () => {
      const name = nameInput.value.trim();
      if (!name) {
        errorEl.textContent = tr('Projektname darf nicht leer sein');
        errorEl.hidden = false;
        nameInput.focus();
        return;
      }
      try {
        const project = await api.createProject({ name, color: colorInput.value });
        close();
        await loadAllData();
        render();
        onOpenProject(project.id);
      } catch (e) {
        errorEl.textContent = (e && e.message) || tr('Projekt konnte nicht erstellt werden.');
        errorEl.hidden = false;
      }
    };
    d.querySelector('.c-yes').onclick = submit;
    d.querySelector('.c-no').onclick = close;
    d.addEventListener('mousedown', (e) => { if (e.target === d) close(); });
    d.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
    });
    nameInput.focus();
  }

  function renderProjects(main) {
    main.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'projects-view';
    wrap.dataset.testid = 'projects-view';
    const all = getData().projects || [];

    const head = document.createElement('div');
    head.className = 'projects-head';
    const active = all.filter((p) => p.status === 'active').length;
    head.innerHTML = `<div><h1>${iconSvg('folder', 'title-icon')}${tr('PROJEKTE')}</h1>
      <div class="subtitle">${active} ${tr(active === 1 ? 'aktives Projekt' : 'aktive Projekte')}</div></div><span class="spacer"></span>
      <button type="button" class="project-create-btn" data-testid="project-create">${iconSvg('folder-plus', 'button-icon')} ${tr('Neues Projekt')}</button>`;
    head.querySelector('[data-testid="project-create"]').onclick = openCreateDialog;
    wrap.appendChild(head);

    const sections = [
      { status: 'active', label: tr('aktiv') },
      { status: 'completed', label: tr('abgeschlossen') },
      { status: 'archived', label: tr('archiviert') },
    ];
    for (const sec of sections) {
      const items = all.filter((p) => p.status === sec.status);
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
        row.innerHTML = `
          <span class="proj-dot proj-dot-lg"${p.color ? ` style="background:${p.color}"` : ''}></span>
          <span class="project-row-name"></span>
          <span class="project-row-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></span>
          <span class="project-row-meta">${tr('{done} von {total} erledigt', { done: counts.done, total: counts.total })}</span>`;
        row.querySelector('.project-row-name').textContent = p.name;
        row.onclick = () => onOpenProject(p.id);
        box.appendChild(row);
      }
      if (!items.length) {
        box.insertAdjacentHTML('beforeend', `<div class="empty-state">${tr('Noch keine Projekte.')}</div>`);
      }
      wrap.appendChild(box);
    }
    main.appendChild(wrap);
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
  projectById, projectCounts, loadAllData,
}) {
  let openId = null;
  let dom = null; // { root, builtFor, els }
  let pendingDesc = null; // { id, html } — survives project switches until flushed
  let descTimer = null;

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
    if (openId && openId !== id) flushDescription();
    openId = id;
    render();
  }

  function close() {
    flushDescription();
    openId = null;
    document.body.classList.remove('project-overlay-open');
    render();
  }

  function isOpen() { return !!openId; }
  function getOpenId() { return openId; }

  function renderTasksInto(box, project) {
    box.innerHTML = '';
    let anyTasks = false;
    for (const listMeta of LISTS.filter((l) => l.id !== 'kanban')) {
      const tasks = sortTasks(
        getData().tasks.filter((t) => t.projectId === project.id && t.list === listMeta.id),
        listMeta.id,
      );
      if (!tasks.length) continue;
      anyTasks = true;
      const group = document.createElement('section');
      group.className = 'project-group';
      group.innerHTML = `<h3><span>${iconSvg(listMeta.icon, `icon-${listMeta.color} section-icon`)}${listMeta.name}</span><span class="kcount">${tasks.length}</span></h3>`;
      for (const t of tasks) group.appendChild(taskRow(t));
      box.appendChild(group);
    }
    if (!anyTasks) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = tr('Noch keine Aufgaben in diesem Projekt.');
      box.appendChild(empty);
    }
  }

  function sync(project) {
    const els = dom.els;
    const counts = projectCounts(project.id);
    const pct = counts.total ? Math.round((counts.done / counts.total) * 100) : 0;
    if (document.activeElement !== els.title) els.title.value = project.name;
    els.dot.style.background = project.color || '';
    const statusLabel = project.status === 'completed' ? tr('abgeschlossen')
      : project.status === 'archived' ? tr('archiviert') : tr('aktiv');
    els.status.textContent = statusLabel;
    els.status.className = `project-status is-${project.status}`;
    els.bar.style.width = `${pct}%`;
    els.progress.setAttribute('aria-valuenow', String(pct));
    els.metaText.textContent = tr('{done} von {total} erledigt', { done: counts.done, total: counts.total });
    els.hint.textContent = counts.open === 0 ? '' : (counts.open === 1
      ? tr('Noch {count} offene Aufgabe', { count: counts.open })
      : tr('Noch {count} offene Aufgaben', { count: counts.open }));
    els.completeBtn.disabled = counts.open > 0 || project.status !== 'active';
    els.reopenBtn.hidden = project.status === 'active';
    els.archiveBtn.hidden = project.status === 'archived';
    renderTasksInto(els.tasksBox, project);
  }

  function build(project) {
    const root = document.createElement('div');
    root.id = 'project-overlay-root';
    root.className = 'overlay-backdrop project-backdrop';
    root.innerHTML = `
      <div class="overlay-card project-overlay-card" data-testid="project-overlay" role="dialog" aria-modal="true" aria-label="${tr('Projekt')}">
        <div class="overlay-head project-head">
          <button type="button" class="project-color-btn" data-testid="project-color" title="${tr('Projektfarbe ändern')}">
            <span class="proj-dot proj-dot-lg" data-el="dot"></span>
          </button>
          <input type="color" class="project-color-input" hidden aria-label="${tr('Projektfarbe')}" />
          <input class="project-title-input" data-testid="project-title" value="" aria-label="${tr('Projektname')}" />
          <span class="project-status" data-el="status"></span>
          <span class="spacer"></span>
          <button type="button" class="btn project-complete-btn" data-testid="project-complete">${iconSvg('check', 'button-icon')} ${tr('Abschließen')}</button>
          <span class="project-open-hint" data-el="hint"></span>
          <button type="button" class="btn" data-testid="project-reopen" hidden>${tr('Wieder öffnen')}</button>
          <button type="button" class="btn" data-testid="project-archive">${tr('Archivieren')}</button>
          <button type="button" class="btn danger-btn" data-testid="project-delete">${tr('Löschen')}</button>
          <button type="button" class="back-btn" data-testid="project-close" title="${tr('Schließen (Esc)')}">✕ ${tr('Schließen')}</button>
        </div>
        <div class="project-scroll">
          <div class="project-meta">
            <div class="project-progress" data-el="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="${tr('Fortschritt')}">
              <div class="project-progress-bar" data-el="bar"></div>
            </div>
            <span data-el="metaText"></span>
          </div>
          <div class="project-section-label">${tr('Beschreibung')}</div>
          <div data-testid="project-description"></div>
          <div class="project-section-label">${tr('Aufgaben in diesem Projekt')}</div>
          <div class="project-add-row">
            <input data-testid="project-quick-add" placeholder="${tr('Neue Aufgabe in diesem Projekt … (Enter)')}" autocomplete="off" spellcheck="false" />
          </div>
          <div data-el="tasksBox"></div>
        </div>
      </div>`;
    document.body.appendChild(root);

    const q = (sel) => root.querySelector(sel);
    const els = {
      dot: q('[data-el="dot"]'),
      title: q('[data-testid="project-title"]'),
      status: q('[data-el="status"]'),
      hint: q('[data-el="hint"]'),
      completeBtn: q('[data-testid="project-complete"]'),
      reopenBtn: q('[data-testid="project-reopen"]'),
      archiveBtn: q('[data-testid="project-archive"]'),
      progress: q('[data-el="progress"]'),
      bar: q('[data-el="bar"]'),
      metaText: q('[data-el="metaText"]'),
      tasksBox: q('[data-el="tasksBox"]'),
    };
    els.title.value = project.name;

    root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
    q('[data-testid="project-close"]').onclick = () => close();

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

    // Color picker (hidden native input behind the dot button)
    const colorInput = q('.project-color-input');
    colorInput.value = project.color && /^#[0-9a-f]{6}$/i.test(project.color) ? project.color : '#5b8cff';
    q('[data-testid="project-color"]').onclick = () => colorInput.click();
    colorInput.onchange = () => {
      api.patchProject(openId, { color: colorInput.value })
        .then(refresh)
        .catch((e) => console.error('[patchProject]', e));
    };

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

    // Rich-text description, exactly like a task note (images via paste/upload)
    buildEditor(
      q('[data-testid="project-description"]'),
      () => (projectById(openId)?.description || ''),
      (html) => {
        const p = projectById(openId);
        if (!p) return;
        p.description = html;
        scheduleDescription(p.id, html);
      },
    );

    // Quick-add into this project (lands in INBOX, project pre-assigned)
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
      render();
    };

    return { root, builtFor: project.id, els };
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
