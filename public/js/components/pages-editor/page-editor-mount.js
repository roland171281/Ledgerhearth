'use strict';

/**
 * Mount the page rail/editor DOM and connect its UI events to the session.
 */
import { installPageDragDiagnostics } from './page-drag-diagnostics.js';
import { installPageNativeDragEvents } from './page-editor-drag-events.js';

/** Mounts the page rail, editor, and interaction handlers.
 * @param {object} __ctx page editor context
 * @returns {void}
 */
export function mountPageEditor(__ctx) {
  
    __ctx.SAVE_DELAY = 600;
  
  
  
    __ctx.list = (__ctx.pages || []).map((p) => ({ ...p }));
  
  
    __ctx.currentId = __ctx.activeId && __ctx.list.some((p) => p.id === __ctx.activeId) ? __ctx.activeId : (__ctx.list[0]?.id || null);
  
  
    __ctx.railCollapsed = false;
  
  
    __ctx.pending = new Map();
  
   // pageId -> { patch, timer }
    __ctx.chains = new Map();
  
   // pageId -> Promise (serialized saves per page)
    __ctx.conflicts = new Set();
    __ctx.nativeDragPageId = null;
    __ctx.nativeDragRenderPending = false;
    installPageDragDiagnostics(__ctx);
  
   // pageIds with unresolved 409 REVISION_CONFLICT
  
    __ctx.host.innerHTML = `
      <div class="pages-shell">
        <nav class="pages-rail" aria-label="${__ctx.tr('Seiten')}">
          <div class="pages-rail-head">
            <span class="pages-rail-title" data-el="titleLabel" ${__ctx.readOnly ? '' : 'hidden'}>${__ctx.tr('Seiten')}</span>
            <button type="button" class="pages-add-head" data-el="add" data-testid="page-add" title="${__ctx.tr('Neue Seite')}" aria-label="${__ctx.tr('Neue Seite')}" ${__ctx.readOnly ? 'hidden' : ''}><span class="pages-add-symbol" aria-hidden="true">＋</span><span class="pages-add-label">${__ctx.tr('Neue Seite')}</span></button>
            <button type="button" class="pages-rail-toggle" data-el="railToggle" title="${__ctx.tr('Seitenleiste einklappen')}" aria-label="${__ctx.tr('Seitenleiste einklappen')}" aria-expanded="true">«</button>
          </div>
          <div class="pages-list" data-el="list" role="tablist" aria-orientation="vertical"></div>
          ${__ctx.onReorder ? `<div class="pages-order-announcement" data-el="orderStatus" role="status" aria-live="polite"></div>` : ''}
        </nav>
        <div class="pages-content" data-el="panel" role="tabpanel">
          <input class="pages-title" data-el="title" data-testid="page-title" aria-label="${__ctx.tr('Seitentitel')}" autocomplete="off" spellcheck="false" ${__ctx.readOnly ? 'readonly' : ''} />
          <div class="pages-conflict" data-el="conflict" data-testid="page-conflict" hidden>
            <span class="pages-conflict-msg">${__ctx.tr('Diese Seite wurde zwischenzeitlich geändert.')}</span>
            <button type="button" data-act="reload">${__ctx.tr('Neu laden')}</button>
            <button type="button" data-act="overwrite">${__ctx.tr('Meine Version speichern')}</button>
          </div>
          <div class="pages-editor" data-el="editor"></div>
        </div>
      </div>`;
  
  
  
    __ctx.shell = __ctx.host.querySelector('.pages-shell');
  
  
    __ctx.railEl = __ctx.host.querySelector('.pages-rail');
  
  
    __ctx.listEl = __ctx.host.querySelector('[data-el="list"]');
  
  
    __ctx.titleInput = __ctx.host.querySelector('[data-el="title"]');
  
  
    __ctx.editorHost = __ctx.host.querySelector('[data-el="editor"]');
  
  
    __ctx.addBtn = __ctx.host.querySelector('[data-el="add"]'); __ctx.titleLabel = __ctx.host.querySelector('[data-el="titleLabel"]');

    __ctx.orderStatusEl = __ctx.host.querySelector('[data-el="orderStatus"]');
  
  
    __ctx.railToggle = __ctx.host.querySelector('[data-el="railToggle"]');
  
  
    __ctx.conflictEl = __ctx.host.querySelector('[data-el="conflict"]');
  
  
    __ctx.editor = null;

    __ctx.listEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      __ctx.trackPageDragPointerDown?.(e, e.target.closest('.page-tab-row'));
    });
  
  
  
    __ctx.titleInput.addEventListener('input', () => {
      if (__ctx.readOnly) return;
      const p = __ctx.current();
      if (!p) return;
      p.title = __ctx.titleInput.value;
      __ctx.schedule(p.id, { title: p.title });
      __ctx.renderList();
      __ctx.emitLocal();
    });
    __ctx.titleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); __ctx.titleInput.blur(); }
      if (e.key === 'Escape' && !__ctx.readOnly) { e.stopPropagation(); __ctx.titleInput.blur(); }
    });
  
  
  
    __ctx.railToggle.addEventListener('click', () => {
      __ctx.railCollapsed = !__ctx.railCollapsed;
      __ctx.railEl.classList.toggle('collapsed', __ctx.railCollapsed);
      __ctx.shell.classList.toggle('rail-collapsed', __ctx.railCollapsed);
      __ctx.railToggle.textContent = __ctx.railCollapsed ? '»' : '«';
      const label = __ctx.railCollapsed ? __ctx.tr('Seitenleiste ausklappen') : __ctx.tr('Seitenleiste einklappen');
      __ctx.railToggle.title = label;
      __ctx.railToggle.setAttribute('aria-label', label);
      __ctx.railToggle.setAttribute('aria-expanded', String(!__ctx.railCollapsed));
    });
  
  
  
    if (__ctx.addBtn) __ctx.addBtn.addEventListener('click', __ctx.addPage);
  
  
  
    __ctx.listEl.addEventListener('keydown', (e) => {
      const tab = e.target.closest('.page-tab');
      if (__ctx.keyboardReorderId) {
        e.stopPropagation();
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          __ctx.movePageInList(__ctx.keyboardReorderId, e.key === 'ArrowDown' ? 1 : -1);
        } else if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          __ctx.finishKeyboardReorder(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          __ctx.finishKeyboardReorder(false);
        }
        return;
      }
      if (__ctx.onReorder && !__ctx.readOnly && !__ctx.reorderPending && !__ctx.collectionMutationPending && tab && e.key === ' ') {
        e.preventDefault();
        __ctx.beginKeyboardReorder(tab.dataset.pageId);
      } else if (e.key === 'ArrowDown') { e.preventDefault(); __ctx.moveSelection(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); __ctx.moveSelection(-1); }
    });

    installPageNativeDragEvents(__ctx);
  
  
  
    __ctx.shell.addEventListener('keydown', (e) => {
      if (!e.altKey) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); __ctx.moveSelection(1); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); __ctx.moveSelection(-1); }
    });
  
  
  
    __ctx.editor = __ctx.buildEditor(
      __ctx.editorHost,
      () => __ctx.current()?.content || '',
      (html) => {
        const p = __ctx.current();
        if (!p || __ctx.readOnly) return;
        p.content = html;
        __ctx.schedule(p.id, { content: html });
        __ctx.emitLocal();
      },
      {
        getProjectId: __ctx.getProjectId,
        getLinkContext: __ctx.getLinkContext ? () => __ctx.getLinkContext(__ctx.currentId) : null,
        onInternalLink: __ctx.onInternalLink,
        readOnly: __ctx.readOnly,
        keepToolbarReadOnly: __ctx.keepToolbarReadOnly,
      },
    );
  
  
    // Title sits below the formatting toolbar, above the text area.
    __ctx.toolbarEl = __ctx.editorHost.querySelector('.toolbar');
  
  
    if (__ctx.toolbarEl) {
      __ctx.toolbarEl.after(__ctx.titleInput);
      __ctx.editorHost.insertBefore(__ctx.conflictEl, __ctx.titleInput.nextSibling);
    }
  
  
    __ctx.conflictEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn || !__ctx.currentId) return;
      if (btn.dataset.act === 'reload') __ctx.reloadConflictedPage(__ctx.currentId);
      else if (btn.dataset.act === 'overwrite') __ctx.forceSavePage(__ctx.currentId);
    });
  
  
  
    __ctx.renderList();
  
  
    if (__ctx.currentId) __ctx.applyActive({ force: true });
  
}
