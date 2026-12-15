'use strict';

import { api } from '../core/api.js';
import { iconSvg } from '../core/icons.js';
import { tr, $, fmtTime, i18n } from '../core/format.js';
import { askConfirm } from '../components/modals.js';
import { buildEditor } from '../components/rich-editor.js';
import { sortTasks } from '../core/sort.js';
import { startCommentEdit } from '../components/comment-edit.js';
import { buildTextDiffEl } from '../core/history-diff.js';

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
          ${iconSvg('folder', 'project-list-icon')}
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
  let descCollapsed = false;
  const taskGroupOpen = new Map(); // `${projectId}:${list}` -> boolean

  function plainText(html) {
    const node = document.createElement('div');
    node.innerHTML = String(html || '').replace(/<\/(p|div|li|h[1-6]|ul|ol)>/gi, '$& ');
    return (node.textContent || '').replace(/\s+/g, ' ').trim();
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
      const key = `${project.id}:${listMeta.id}`;
      if (!taskGroupOpen.has(key)) taskGroupOpen.set(key, listMeta.id !== 'done');
      const open = taskGroupOpen.get(key);

      const card = document.createElement('section');
      card.className = 'project-task-card';
      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'project-task-head';
      head.setAttribute('aria-expanded', String(open));
      head.innerHTML = `<span class="project-task-caret">▾</span>
        <span class="project-task-title">${iconSvg(listMeta.icon, `icon-${listMeta.color} section-icon`)}${listMeta.name}</span>
        <span class="kcount">${tasks.length}</span>`;
      const body = document.createElement('div');
      body.className = 'project-task-body';
      body.hidden = !open;
      for (const t of tasks) body.appendChild(taskRow(t));
      head.onclick = () => {
        const next = body.hidden;
        body.hidden = !next;
        head.setAttribute('aria-expanded', String(next));
        taskGroupOpen.set(key, next);
      };
      card.append(head, body);
      box.appendChild(card);
    }
    if (!anyTasks) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = tr('Noch keine Aufgaben in diesem Projekt.');
      box.appendChild(empty);
    }
  }

  function buildProjectComments(c, projectId) {
    c.innerHTML = `
      <h3 id="project-comments-toggle" title="${tr('Ein-/Ausklappen')}">${iconSvg('message-square', 'icon-comments section-icon')}${tr('Kommentare')} <span class="kcount" id="project-comments-count"></span><span class="c-caret">▾</span></h3>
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
      if (count) count.textContent = comments.length ? String(comments.length) : '';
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
      <h3 id="project-history-toggle" title="${tr('Änderungshistorie ein-/ausklappen')}">${iconSvg('history', 'icon-history section-icon')}${tr('Verlauf')} <span class="kcount" id="project-history-count"></span><span class="c-caret">▾</span></h3>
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
        if (count) count.textContent = history.length ? String(history.length) : '';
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

  function sync(project) {
    const els = dom.els;
    const counts = projectCounts(project.id);
    const pct = counts.total ? Math.round((counts.done / counts.total) * 100) : 0;
    if (document.activeElement !== els.title) els.title.value = project.name;
    els.titleBlock.style.borderLeftColor = project.color || 'var(--border)';
    els.colorInput.value = project.color && /^#[0-9a-f]{6}$/i.test(project.color) ? project.color : '#5b8cff';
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
    els.taskCount.textContent = String(counts.total);
    els.descPreview.textContent = plainText(project.description)
      ? plainText(project.description).slice(0, 150)
      : tr('Keine Beschreibung');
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
    root.className = 'overlay-backdrop project-backdrop';
    root.innerHTML = `
      <div class="overlay-card project-overlay-card" data-testid="project-overlay" role="dialog" aria-modal="true" aria-label="${tr('Projekt')}">
        <div class="overlay-head project-head">
          <div class="project-title-block">
            <span class="project-color-line" data-el="colorLine"></span>
            <input class="project-title-input" data-testid="project-title" value="" aria-label="${tr('Projektname')}" />
            <div class="project-subline">
              <span class="project-status" data-el="status"></span>
              <span class="project-progress project-progress-sm" data-el="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="${tr('Fortschritt')}">
                <span class="project-progress-bar" data-el="bar"></span>
              </span>
              <span class="project-meta" data-el="metaText"></span>
              <span class="project-open-hint" data-el="hint"></span>
            </div>
          </div>
          <span class="spacer"></span>
          <button type="button" class="btn project-complete-btn" data-testid="project-complete">${iconSvg('check', 'button-icon')} ${tr('Abschließen')}</button>
          <button type="button" class="btn" data-testid="project-reopen" hidden>${tr('Wieder öffnen')}</button>
          <button type="button" class="btn" data-testid="project-archive">${tr('Archivieren')}</button>
          <details class="project-more">
            <summary title="${tr('Mehr')}" aria-label="${tr('Mehr')}">⋯</summary>
            <div class="project-more-menu">
              <label class="project-color-menu">${tr('Farbe')}<input type="color" data-el="color" aria-label="${tr('Projektfarbe')}" /></label>
              <button type="button" class="danger-btn" data-testid="project-delete">${tr('Löschen')}</button>
            </div>
          </details>
          <button type="button" class="back-btn" data-testid="project-close" title="${tr('Schließen (Esc)')}">✕ ${tr('Schließen')}</button>
        </div>
        <div class="project-scroll">
          <section class="project-desc-card" data-el="descCard">
            <button type="button" class="project-desc-head" data-el="descToggle" aria-expanded="true">
              <span class="project-desc-caret">▾</span>
              <span class="project-desc-title">${tr('Beschreibung')}</span>
              <span class="project-desc-preview" data-el="descPreview"></span>
            </button>
            <div class="project-desc-body" data-testid="project-description"></div>
          </section>
          <section class="project-tasks">
            <div class="project-tasks-head">
              <h2>${tr('Aufgaben')}</h2>
              <span class="project-task-count" data-el="taskCount"></span>
              <span class="spacer"></span>
            </div>
            <div class="project-add-row">
              <input data-testid="project-quick-add" placeholder="${tr('Neue Aufgabe in diesem Projekt … (Enter)')}" autocomplete="off" spellcheck="false" />
            </div>
            <div class="add-picker project-existing-picker" data-el="existingPicker">
              <button type="button" class="add-toggle" data-el="existingToggle">${tr('+ Bestehende Aufgabe hinzufügen …')}</button>
              <div class="add-panel" data-el="existingPanel" style="display:none">
                <input data-el="existingSearch" placeholder="${tr('Suchen …')}" autocomplete="off" spellcheck="false" />
                <div data-el="existingGroups"></div>
              </div>
            </div>
            <div data-el="tasksBox"></div>
          </section>
          <div class="comments-block overlay-comments" data-el="comments"></div>
          <div class="comments-block overlay-history collapsed" data-el="history"></div>
        </div>
      </div>`;
    document.body.appendChild(root);

    const q = (sel) => root.querySelector(sel);
    const els = {
      titleBlock: q('.project-title-block'),
      colorLine: q('[data-el="colorLine"]'),
      colorInput: q('[data-el="color"]'),
      title: q('[data-testid="project-title"]'),
      status: q('[data-el="status"]'),
      hint: q('[data-el="hint"]'),
      completeBtn: q('[data-testid="project-complete"]'),
      reopenBtn: q('[data-testid="project-reopen"]'),
      archiveBtn: q('[data-testid="project-archive"]'),
      progress: q('[data-el="progress"]'),
      bar: q('[data-el="bar"]'),
      metaText: q('[data-el="metaText"]'),
      taskCount: q('[data-el="taskCount"]'),
      descCard: q('[data-el="descCard"]'),
      descToggle: q('[data-el="descToggle"]'),
      descPreview: q('[data-el="descPreview"]'),
      tasksBox: q('[data-el="tasksBox"]'),
      comments: q('[data-el="comments"]'),
      history: q('[data-el="history"]'),
    };
    els.title.value = project.name;
    descCollapsed = !plainText(project.description);

    root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
    q('[data-testid="project-close"]').onclick = () => close();

    // Description can collapse to a short preview, like the HEUTE cards.
    els.descToggle.onclick = () => {
      descCollapsed = !descCollapsed;
      els.descCard.classList.toggle('collapsed', descCollapsed);
      els.descToggle.setAttribute('aria-expanded', String(!descCollapsed));
      if (!descCollapsed) els.descCard.querySelector('.editor')?.focus();
      else els.descToggle.focus();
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

    // Color lives in the quiet "more" menu, not as an unexplained dot in the header.
    els.colorInput.onchange = () => {
      api.patchProject(openId, { color: els.colorInput.value })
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
        els.descPreview.textContent = plainText(html).slice(0, 150) || tr('Keine Beschreibung');
        scheduleDescription(p.id, html);
      },
    );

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
          .filter((t) => !t._draft && t.list === gid && t.projectId !== openId)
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
            existingPanel.style.display = 'none';
            existingSearch.value = '';
            render();
          };
          list.appendChild(item);
        }
        head.onclick = () => {
          const isOpen = group.classList.toggle('open');
          list.style.display = isOpen ? '' : 'none';
          head.querySelector('.caret-mini').textContent = isOpen ? '▾' : '▸';
        };
        group.append(head, list);
        existingGroups.appendChild(group);
      }
      if (!existingGroups.children.length) {
        existingGroups.innerHTML = `<div class="add-empty">${tr('Keine Treffer')}</div>`;
      }
    };
    existingToggle.onclick = () => {
      const show = existingPanel.style.display === 'none';
      existingPanel.style.display = show ? '' : 'none';
      if (show) {
        existingSearch.value = '';
        renderExistingGroups('');
        existingSearch.focus();
        requestAnimationFrame(() => existingPanel.scrollIntoView({ block: 'nearest' }));
      }
    };
    existingSearch.oninput = () => renderExistingGroups(existingSearch.value);

    buildProjectComments(els.comments, project.id);
    buildProjectHistory(els.history, project.id);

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
