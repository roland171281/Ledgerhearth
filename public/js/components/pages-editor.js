'use strict';

import { buildEditor } from './rich-editor.js';
import { iconSvg } from '../core/icons.js';
import { tr } from '../core/format.js';

/**
 * Reusable page tabs widget: a vertical page rail plus one rich-text editor.
 *
 * Entity-agnostic: the host supplies persistence via callbacks, so the same
 * component can drive project description pages, task notes or day notes.
 * The rich-text editor instance is built once and content is swapped with
 * setValue(), keeping selection/image overlays (and drafts) intact.
 *
 * @param {object} opts
 * @param {HTMLElement} opts.host             container (innerHTML is replaced)
 * @param {Array} opts.pages                  [{ id, title, content }]
 * @param {string} [opts.activeId]
 * @param {boolean} [opts.readOnly]
 * @param {() => string|null} [opts.getProjectId]
 * @param {() => Promise<object>} opts.onCreate
 * @param {(id: string, patch: object) => Promise<any>} opts.onSave
 * @param {(id: string) => Promise<object>} [opts.onReload]  load latest page on conflict
 * @param {(page: object) => Promise<boolean>} [opts.onDelete]  false = keep
 * @param {(pages: Array) => void} [opts.onLocalChange]
 */
function createPagesEditor({
  host,
  pages = [],
  activeId = null,
  readOnly = false,
  getProjectId = null,
  onCreate = null,
  onSave = null,
  onReload = null,
  onDelete = null,
  onLocalChange = null,
} = {}) {
  const SAVE_DELAY = 600;

  let list = (pages || []).map((p) => ({ ...p }));
  let currentId = activeId && list.some((p) => p.id === activeId) ? activeId : (list[0]?.id || null);
  let railCollapsed = false;
  const pending = new Map(); // pageId -> { patch, timer }
  const chains = new Map(); // pageId -> Promise (serialized saves per page)
  const conflicts = new Set(); // pageIds with unresolved 409 REVISION_CONFLICT

  host.innerHTML = `
    <div class="pages-shell">
      <nav class="pages-rail" aria-label="${tr('Seiten')}">
        <div class="pages-rail-head">
          <span class="pages-rail-title">${tr('Seiten')}</span>
          ${readOnly ? '' : `<button type="button" class="pages-add" data-el="add" data-testid="page-add" title="${tr('Neue Seite')}" aria-label="${tr('Neue Seite')}">+</button>`}
          <button type="button" class="pages-rail-toggle" data-el="railToggle" title="${tr('Seitenleiste einklappen')}" aria-label="${tr('Seitenleiste einklappen')}">«</button>
        </div>
        <div class="pages-list" data-el="list" role="tablist" aria-orientation="vertical"></div>
      </nav>
      <div class="pages-content" data-el="panel" role="tabpanel">
        <input class="pages-title" data-el="title" data-testid="page-title" aria-label="${tr('Seitentitel')}" autocomplete="off" spellcheck="false" ${readOnly ? 'readonly' : ''} />
        <div class="pages-conflict" data-el="conflict" data-testid="page-conflict" hidden>
          <span class="pages-conflict-msg">${tr('Diese Seite wurde zwischenzeitlich geändert.')}</span>
          <button type="button" data-act="reload">${tr('Neu laden')}</button>
          <button type="button" data-act="overwrite">${tr('Meine Version speichern')}</button>
        </div>
        <div class="pages-editor" data-el="editor"></div>
      </div>
    </div>`;

  const shell = host.querySelector('.pages-shell');
  const railEl = host.querySelector('.pages-rail');
  const listEl = host.querySelector('[data-el="list"]');
  const titleInput = host.querySelector('[data-el="title"]');
  const editorHost = host.querySelector('[data-el="editor"]');
  const addBtn = host.querySelector('[data-el="add"]');
  const railToggle = host.querySelector('[data-el="railToggle"]');
  const conflictEl = host.querySelector('[data-el="conflict"]');
  let editor = null;

  function current() {
    return list.find((p) => p.id === currentId) || null;
  }

  function emitLocal() {
    onLocalChange?.(list);
  }

  function updateConflictBanner() {
    if (!conflictEl) return;
    conflictEl.hidden = !(currentId && conflicts.has(currentId));
  }
  function applySavedMeta(page, res) {
    if (!page || !res) return;
    if (res.revision !== undefined) page.revision = res.revision;
    if (res.updatedAt !== undefined) page.updatedAt = res.updatedAt;
    if (res.updatedBy !== undefined) page.updatedBy = res.updatedBy;
  }

  function schedule(id, patch) {
    const cur = pending.get(id) || { patch: {} };
    cur.patch = { ...cur.patch, ...patch };
    if (cur.timer) clearTimeout(cur.timer);
    cur.timer = setTimeout(() => {
      pending.delete(id);
      if (!conflicts.has(id)) enqueue(id, cur.patch);
    }, SAVE_DELAY);
    pending.set(id, cur);
  }

  function enqueue(id, patch) {
    if (!onSave) return Promise.resolve();
    if (conflicts.has(id)) return Promise.resolve();
    const prev = chains.get(id) || Promise.resolve();
    const next = prev.catch(() => {}).then(async () => {
      if (conflicts.has(id)) return null;
      const p = list.find((x) => x.id === id);
      const payload = { ...patch };
      if (p && p.revision !== undefined && p.revision !== null) payload.expectedRevision = p.revision;
      try {
        const res = await onSave(id, payload);
        applySavedMeta(p, res);
        return res;
      } catch (err) {
        if (err && err.code === 'REVISION_CONFLICT') {
          conflicts.add(id);
          const pend = pending.get(id);
          if (pend) { clearTimeout(pend.timer); pending.delete(id); }
          updateConflictBanner();
        } else {
          console.error('[pages-editor save]', err);
        }
        return null;
      }
    });
    chains.set(id, next.catch(() => {}));
    const cleanup = chains.get(id);
    cleanup.finally(() => { if (chains.get(id) === cleanup) chains.delete(id); });
    return next.catch(() => {});
  }

  function flushPage(id) {
    if (!id) return Promise.resolve();
    const cur = pending.get(id);
    if (cur) {
      clearTimeout(cur.timer);
      pending.delete(id);
      if (!conflicts.has(id)) enqueue(id, cur.patch);
    }
    return chains.get(id) || Promise.resolve();
  }

  async function reloadConflictedPage(id) {
    if (!onReload) return;
    const idx = list.findIndex((p) => p.id === id);
    if (idx === -1) return;
    const pend = pending.get(id);
    if (pend) { clearTimeout(pend.timer); pending.delete(id); }
    try {
      const latest = await onReload(id);
      if (!latest) return;
      list[idx] = { ...latest };
      conflicts.delete(id);
      if (currentId === id) {
        if (document.activeElement !== titleInput) titleInput.value = latest.title || '';
        if (editor.getValue() !== (latest.content || '')) editor.setValue(latest.content || '');
      }
      renderList();
      emitLocal();
    } catch (err) {
      console.error('[pages-editor reload]', err);
    }
  }

  async function forceSavePage(id) {
    const p = list.find((x) => x.id === id);
    if (!p || !onSave) return;
    const pend = pending.get(id);
    if (pend) { clearTimeout(pend.timer); pending.delete(id); }
    await (chains.get(id) || Promise.resolve());
    conflicts.delete(id);
    updateConflictBanner();
    try {
      const res = await onSave(id, { title: p.title, content: p.content });
      applySavedMeta(p, res);
      updateConflictBanner();
      emitLocal();
    } catch (err) {
      if (err && err.code === 'REVISION_CONFLICT') {
        conflicts.add(id);
        updateConflictBanner();
      } else {
        console.error('[pages-editor overwrite]', err);
      }
    }
  }

  function flush() {
    const ids = new Set([...pending.keys(), ...chains.keys()]);
    return Promise.all([...ids].map(flushPage));
  }

  function renderList() {
    listEl.innerHTML = '';
    for (const p of list) {
      const row = document.createElement('div');
      row.className = 'page-tab-row' + (p.id === currentId ? ' active' : '');
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'page-tab';
      tab.dataset.pageId = p.id;
      tab.dataset.testid = 'page-tab';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(p.id === currentId));
      tab.tabIndex = p.id === currentId ? 0 : -1;
      tab.innerHTML = `<span class="page-tab-ico">${iconSvg('file-text')}</span><span class="page-tab-title"></span>`;
      tab.querySelector('.page-tab-title').textContent = p.title || tr('Ohne Titel');
      tab.onclick = () => select(p.id);
      row.appendChild(tab);
      if (!readOnly) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'page-tab-del';
        del.dataset.testid = 'page-delete';
        del.title = tr('Seite löschen');
        del.setAttribute('aria-label', tr('Seite löschen'));
        del.textContent = '✕';
        del.onclick = (e) => { e.stopPropagation(); removePage(p); };
        row.appendChild(del);
      }
      listEl.appendChild(row);
    }
    updateConflictBanner();
  }

  function applyActive({ force = false } = {}) {
    const p = current();
    if (!p) return;
    if (document.activeElement !== titleInput) titleInput.value = p.title || '';
    const content = p.content || '';
    if (force || document.activeElement !== editor.element) {
      if (editor.getValue() !== content) editor.setValue(content);
    }
  }

  function select(id) {
    if (id === currentId || !list.some((p) => p.id === id)) return;
    // Capture the draft of the page we leave immediately; saves stay serialized.
    flushPage(currentId);
    currentId = id;
    renderList();
    applyActive({ force: true });
    emitLocal();
  }

  function moveSelection(delta) {
    if (list.length < 2 || !currentId) return;
    const i = list.findIndex((p) => p.id === currentId);
    const next = list[(i + delta + list.length) % list.length];
    select(next.id);
    listEl.querySelector(`.page-tab[data-page-id="${CSS.escape(next.id)}"]`)?.focus();
  }

  function setPages(next) {
    const nextList = (next || []).map((p) => ({ ...p }));
    const oldById = new Map(list.map((p) => [p.id, p]));
    list = nextList.map((p) => {
      const old = oldById.get(p.id);
      // Keep the local object (draft, revision base and in-flight save
      // reference) whenever this page has unsaved or in-flight changes or an
      // unresolved revision conflict. Otherwise another client's SSE update
      // would advance our revision base and silently overwrite their change.
      if (old && (pending.has(p.id) || chains.has(p.id) || conflicts.has(p.id))) return old;
      return p;
    });
    if (!list.some((p) => p.id === currentId)) currentId = list[0]?.id || null;
    renderList();
    if (!currentId) {
      titleInput.value = '';
      editor.setValue('');
      return;
    }
    applyActive();
  }

  async function addPage() {
    if (!onCreate || readOnly) return;
    await flushPage(currentId);
    addBtn.disabled = true;
    try {
      const page = await onCreate();
      if (!page) return;
      list.push({ ...page });
      currentId = page.id;
      renderList();
      applyActive({ force: true });
      emitLocal();
      titleInput.focus();
      titleInput.select();
    } catch (err) {
      console.error('[pages-editor add]', err);
    } finally {
      addBtn.disabled = false;
    }
  }

  async function removePage(page) {
    let ok = true;
    if (onDelete) {
      try {
        const result = await onDelete(page, list);
        if (result === false) return;
        if (result === undefined) ok = true;
      } catch (err) {
        console.error('[pages-editor delete]', err);
        return;
      }
    }
    if (!ok) return;
    const cur = pending.get(page.id);
    if (cur) { clearTimeout(cur.timer); pending.delete(page.id); }
    conflicts.delete(page.id);
    list = list.filter((p) => p.id !== page.id);
    if (currentId === page.id) currentId = list[0]?.id || null;
    renderList();
    if (currentId) applyActive({ force: true });
    emitLocal();
  }

  if (!readOnly) {
    titleInput.addEventListener('input', () => {
      const p = current();
      if (!p) return;
      p.title = titleInput.value;
      schedule(p.id, { title: p.title });
      renderList();
      emitLocal();
    });
    titleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); titleInput.blur(); }
      if (e.key === 'Escape') { e.stopPropagation(); titleInput.blur(); }
    });
  }

  railToggle.addEventListener('click', () => {
    railCollapsed = !railCollapsed;
    railEl.classList.toggle('collapsed', railCollapsed);
    shell.classList.toggle('rail-collapsed', railCollapsed);
    railToggle.textContent = railCollapsed ? '»' : '«';
    const label = railCollapsed ? tr('Seitenleiste ausklappen') : tr('Seitenleiste einklappen');
    railToggle.title = label;
    railToggle.setAttribute('aria-label', label);
  });

  if (addBtn) addBtn.addEventListener('click', addPage);

  listEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1); }
  });

  shell.addEventListener('keydown', (e) => {
    if (!e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); moveSelection(1); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); moveSelection(-1); }
  });

  editor = buildEditor(
    editorHost,
    () => current()?.content || '',
    (html) => {
      const p = current();
      if (!p || readOnly) return;
      p.content = html;
      schedule(p.id, { content: html });
      emitLocal();
    },
    { getProjectId, readOnly },
  );
  // Title sits below the formatting toolbar, above the text area.
  const toolbarEl = editorHost.querySelector('.toolbar');
  if (toolbarEl) {
    toolbarEl.after(titleInput);
    editorHost.insertBefore(conflictEl, titleInput.nextSibling);
  }
  conflictEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn || !currentId) return;
    if (btn.dataset.act === 'reload') reloadConflictedPage(currentId);
    else if (btn.dataset.act === 'overwrite') forceSavePage(currentId);
  });

  renderList();
  if (currentId) applyActive({ force: true });

  return {
    getActiveId: () => currentId,
    getPages: () => list,
    setPages,
    select,
    flush,
    focusTitle: () => { titleInput.focus(); titleInput.select(); },
    focusEditor: () => editor.focus(),
  };
}

export { createPagesEditor };
