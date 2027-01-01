'use strict';

/**
 * Page editor session: selection, conflict handling and serialized persistence.
 */

export function installPageEditorSession(__ctx) {
  
  
    function current() {
      return __ctx.list.find((p) => p.id === __ctx.currentId) || null;
    }
  
  
  
    function emitLocal() {
      __ctx.onLocalChange?.(__ctx.list);
    }
  
  
  
    function updateConflictBanner() {
      if (!__ctx.conflictEl) return;
      __ctx.conflictEl.hidden = !(__ctx.currentId && __ctx.conflicts.has(__ctx.currentId));
    }
  
  
    function applySavedMeta(page, res) {
      if (!page || !res) return;
      if (res.revision !== undefined) page.revision = res.revision;
      if (res.updatedAt !== undefined) page.updatedAt = res.updatedAt;
      if (res.updatedBy !== undefined) page.updatedBy = res.updatedBy;
      if (res.preservationToken !== undefined) page.preservationToken = res.preservationToken;
    }
  
  
  
    function schedule(id, patch) {
      const cur = __ctx.pending.get(id) || { patch: {} };
      cur.patch = { ...cur.patch, ...patch };
      if (cur.timer) clearTimeout(cur.timer);
      cur.timer = setTimeout(() => {
        __ctx.pending.delete(id);
        if (!__ctx.conflicts.has(id)) __ctx.enqueue(id, cur.patch);
      }, __ctx.SAVE_DELAY);
      __ctx.pending.set(id, cur);
    }
  
  
  
    function enqueue(id, patch) {
      if (!__ctx.onSave) return Promise.resolve();
      if (__ctx.conflicts.has(id)) return Promise.resolve();
      const prev = __ctx.chains.get(id) || Promise.resolve();
      const next = prev.catch(() => {}).then(async () => {
        if (__ctx.conflicts.has(id)) return null;
        const p = __ctx.list.find((x) => x.id === id);
        const payload = { ...patch };
        if (p?.preservationToken) payload.preservationToken = p.preservationToken;
        if (p && p.revision !== undefined && p.revision !== null) payload.expectedRevision = p.revision;
        try {
          const res = await __ctx.onSave(id, payload);
          __ctx.applySavedMeta(p, res);
          return res;
        } catch (err) {
          if (err && err.code === 'REVISION_CONFLICT') {
            __ctx.conflicts.add(id);
            const pend = __ctx.pending.get(id);
            if (pend) { clearTimeout(pend.timer); __ctx.pending.delete(id); }
            __ctx.updateConflictBanner();
          } else {
            console.error('[pages-editor save]', err);
          }
          return null;
        }
      });
      __ctx.chains.set(id, next.catch(() => {}));
      const cleanup = __ctx.chains.get(id);
      cleanup.finally(() => { if (__ctx.chains.get(id) === cleanup) __ctx.chains.delete(id); });
      return next.catch(() => {});
    }
  
  
  
    function flushPage(id) {
      if (!id) return Promise.resolve();
      const cur = __ctx.pending.get(id);
      if (cur) {
        clearTimeout(cur.timer);
        __ctx.pending.delete(id);
        if (!__ctx.conflicts.has(id)) __ctx.enqueue(id, cur.patch);
      }
      return __ctx.chains.get(id) || Promise.resolve();
    }
  
  
  
    async function reloadConflictedPage(id) {
      if (!__ctx.onReload) return;
      const idx = __ctx.list.findIndex((p) => p.id === id);
      if (idx === -1) return;
      const pend = __ctx.pending.get(id);
      if (pend) { clearTimeout(pend.timer); __ctx.pending.delete(id); }
      try {
        const latest = await __ctx.onReload(id);
        if (!latest) return;
        __ctx.list[idx] = { ...latest };
        __ctx.conflicts.delete(id);
        if (__ctx.currentId === id) {
          if (document.activeElement !== __ctx.titleInput) __ctx.titleInput.value = latest.title || '';
          if (__ctx.editor.getValue() !== (latest.content || '')) __ctx.editor.setValue(latest.content || '');
        }
        __ctx.renderList();
        __ctx.emitLocal();
      } catch (err) {
        console.error('[pages-editor reload]', err);
      }
    }
  
  
  
    async function forceSavePage(id) {
      const p = __ctx.list.find((x) => x.id === id);
      if (!p || !__ctx.onSave) return;
      const pend = __ctx.pending.get(id);
      if (pend) { clearTimeout(pend.timer); __ctx.pending.delete(id); }
      await (__ctx.chains.get(id) || Promise.resolve());
      __ctx.conflicts.delete(id);
      __ctx.updateConflictBanner();
      try {
        const res = await __ctx.onSave(id, {
          title: p.title, content: p.content, preservationToken: p.preservationToken,
        });
        __ctx.applySavedMeta(p, res);
        __ctx.updateConflictBanner();
        __ctx.emitLocal();
      } catch (err) {
        if (err && err.code === 'REVISION_CONFLICT') {
          __ctx.conflicts.add(id);
          __ctx.updateConflictBanner();
        } else {
          console.error('[pages-editor overwrite]', err);
        }
      }
    }
  
  
  
    function flush() {
      const ids = new Set([...__ctx.pending.keys(), ...__ctx.chains.keys()]);
      return Promise.all([...ids].map(__ctx.flushPage));
    }
  
  
  
    function renderList() {
      if (__ctx.nativeDragPageId) {
        __ctx.nativeDragRenderPending = true;
        __ctx.logPageDragDiagnostic?.('render-deferred', {
          sourceId: __ctx.nativeDragPageId,
          order: __ctx.list.map((page) => page.id),
        });
        return;
      }
      __ctx.listEl.innerHTML = '';
      for (const p of __ctx.list) {
        const row = document.createElement('div');
        row.className = 'page-tab-row' + (p.id === __ctx.currentId ? ' active' : '') +
          (__ctx.keyboardReorderId === p.id ? ' keyboard-dragging' : '');
        row.dataset.pageId = p.id;
        row.draggable = !!(__ctx.onReorder && !__ctx.readOnly && !__ctx.reorderPending &&
          !__ctx.collectionMutationPending && !__ctx.keyboardReorderId);
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'page-tab';
        tab.dataset.pageId = p.id;
        tab.dataset.testid = 'page-tab';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(p.id === __ctx.currentId));
        tab.setAttribute('aria-label', p.title || __ctx.tr('Ohne Titel'));
        tab.tabIndex = p.id === __ctx.currentId ? 0 : -1;
        tab.innerHTML = '<span class="page-tab-title"></span>';
        tab.querySelector('.page-tab-title').textContent = p.title || __ctx.tr('Ohne Titel');
        if (__ctx.onReorder && !__ctx.readOnly) {
          const hint = document.createElement('span');
          hint.id = `page-reorder-hint-${p.id}`;
          hint.className = 'pages-reorder-hint';
          hint.textContent = __ctx.tr('Leertaste startet das Verschieben. Mit Pfeiltasten bewegen, mit Leertaste oder Eingabetaste speichern, mit Escape abbrechen.');
          tab.setAttribute('aria-describedby', hint.id);
          row.appendChild(hint);
        }
        tab.onclick = () => __ctx.select(p.id);
        row.appendChild(tab);
        if (!__ctx.readOnly) {
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'page-tab-del';
          del.dataset.testid = 'page-delete';
          del.title = __ctx.tr('Seite löschen');
          del.setAttribute('aria-label', __ctx.tr('Seite löschen'));
          del.textContent = '✕';
          del.disabled = __ctx.reorderPending || __ctx.collectionMutationPending || __ctx.keyboardReorderId;
          del.onclick = (e) => { e.stopPropagation(); __ctx.removePage(p); };
          row.appendChild(del);
        }
        __ctx.listEl.appendChild(row);
      }
      __ctx.updateConflictBanner();
      if (__ctx.addBtn) {
        __ctx.addBtn.hidden = __ctx.readOnly;
        __ctx.addBtn.disabled = __ctx.reorderPending || __ctx.collectionMutationPending || __ctx.keyboardReorderId;
      }
      if (__ctx.titleLabel) __ctx.titleLabel.hidden = !__ctx.readOnly;
    }

    function applyActive({ force = false } = {}) {
      const p = __ctx.current();
      if (!p) return;
      if (document.activeElement !== __ctx.titleInput) __ctx.titleInput.value = p.title || '';
      const content = p.content || '';
      if (force || document.activeElement !== __ctx.editor.element) {
        if (__ctx.editor.getValue() !== content) __ctx.editor.setValue(content);
      }
    }
  
  
  
    function select(id) {
      if (id === __ctx.currentId || !__ctx.list.some((p) => p.id === id)) return;
      // Capture the draft of the page we leave immediately; saves stay serialized.
      __ctx.flushPage(__ctx.currentId);
      __ctx.currentId = id;
      __ctx.renderList();
      __ctx.applyActive({ force: true });
      __ctx.emitLocal();
    }
  
  
  
    function moveSelection(delta) {
      if (__ctx.list.length < 2 || !__ctx.currentId) return;
      const i = __ctx.list.findIndex((p) => p.id === __ctx.currentId);
      const next = __ctx.list[(i + delta + __ctx.list.length) % __ctx.list.length];
      __ctx.select(next.id);
      __ctx.listEl.querySelector(`.page-tab[data-page-id="${CSS.escape(next.id)}"]`)?.focus();
    }

  return { current, emitLocal, updateConflictBanner, applySavedMeta, schedule, enqueue, flushPage, reloadConflictedPage, forceSavePage, flush, renderList, applyActive, select, moveSelection };
}
