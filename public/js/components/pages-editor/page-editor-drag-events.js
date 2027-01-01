/**
 * Native page drag lifecycle and drop-target marker handling.
 *
 * The page editor context owns list state, drag state, diagnostics and reorder
 * actions; this module owns only the native DOM event bindings for that lifecycle.
 */
const PAGE_DRAG_MIME = 'application/x-mytodos-page-id';

/** Installs native drag handlers on the page list.
 * @param {object} __ctx page editor context
 * @returns {void}
 */
export function installPageNativeDragEvents(__ctx) {
    __ctx.listEl.addEventListener('dragstart', (e) => {
      const row = e.target.closest('.page-tab-row');
      const refusal = __ctx.reorderPending ? 'reorder-pending' : __ctx.keyboardReorderId ? 'keyboard-reorder' :
        __ctx.collectionMutationPending ? 'collection-pending' : null;
      if (!row || refusal) {
        __ctx.logPageDragDiagnostic?.('dragstart-refused', {
          sourceId: row?.dataset.pageId || null,
          reason: refusal || 'no-page-row',
        });
        return e.preventDefault();
      }
      __ctx.nativeDragPageId = row.dataset.pageId;
      e.dataTransfer?.setData('text/plain', row.dataset.pageId);
      e.dataTransfer?.setData(PAGE_DRAG_MIME, row.dataset.pageId);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      __ctx.nativeDragDropObserved = false;
      __ctx.nativeDragDropAccepted = false;
      __ctx.markPageDragPointerStarted?.(__ctx.nativeDragPageId);
      __ctx.markPageDragNativeStarted?.();
      __ctx.logPageDragDiagnostic?.('dragstart', {
        sourceId: __ctx.nativeDragPageId,
        rowConnected: row.isConnected,
        draggable: row.draggable,
        transferTypes: e.dataTransfer ? [...e.dataTransfer.types] : [],
        effectAllowed: e.dataTransfer?.effectAllowed || null,
        order: __ctx.list.map((page) => page.id),
      });
      row?.classList.add('dragging');
    });
    const clearDropMarkers = (keep = null) => {
      if (!keep) __ctx.nativeDragMarker = null;
      __ctx.listEl.querySelectorAll('.drop-before, .drop-after').forEach((el) => {
        if (el !== keep) el.classList.remove('drop-before', 'drop-after');
      });
    };
    __ctx.listEl.addEventListener('dragover', (e) => {
      __ctx.notePageDragNativeActivity?.();
      const row = e.target.closest('.page-tab-row');
      const sourceId = __ctx.nativeDragPageId;
      const isPageDrag = sourceId && e.dataTransfer?.types.includes(PAGE_DRAG_MIME) &&
        __ctx.list.some((page) => page.id === sourceId);
      if (!row || !isPageDrag || __ctx.reorderPending || __ctx.keyboardReorderId || __ctx.collectionMutationPending) {
        if (!row || !isPageDrag) clearDropMarkers();
        return;
      }
      e.preventDefault();
      clearDropMarkers(row);
      row.classList.remove('drop-before', 'drop-after');
      const after = e.clientY >= row.getBoundingClientRect().top + row.offsetHeight / 2;
      row.classList.add(after ? 'drop-after' : 'drop-before');
      const marker = `${row.dataset.pageId}:${after ? 'after' : 'before'}`;
      if (marker !== __ctx.nativeDragMarker) {
        __ctx.nativeDragMarker = marker;
        __ctx.logPageDragDiagnostic?.('drop-marker', {
          sourceId: __ctx.nativeDragPageId,
          targetId: row.dataset.pageId,
          position: after ? 'after' : 'before',
          clientY: e.clientY,
          rowTop: row.getBoundingClientRect().top,
          rowHeight: row.offsetHeight,
        });
      }
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    });
    __ctx.listEl.addEventListener('dragleave', (e) => {
      if (e.relatedTarget && __ctx.listEl.contains(e.relatedTarget)) return;
      clearDropMarkers();
    });
    __ctx.listEl.addEventListener('drop', (e) => {
      const row = e.target.closest('.page-tab-row');
      const sourceId = e.dataTransfer?.getData(PAGE_DRAG_MIME);
      __ctx.nativeDragDropObserved = true;
      __ctx.logPageDragDiagnostic?.('drop-received', {
        sourceId: sourceId || null,
        targetId: row?.dataset.pageId || null,
        targetTag: e.target.tagName,
        targetClass: typeof e.target.className === 'string' ? e.target.className : '',
        transferTypes: e.dataTransfer ? [...e.dataTransfer.types] : [],
        effect: e.dataTransfer?.dropEffect || null,
      });
      if (!row || !sourceId || sourceId !== __ctx.nativeDragPageId) {
        __ctx.logPageDragDiagnostic?.('drop-rejected', { reason: !row ? 'no-page-row' : 'not-an-active-page-drag' });
        clearDropMarkers();
        return;
      }
      e.preventDefault();
      const after = row.classList.contains('drop-after');
      __ctx.nativeDragDropAccepted = true;
      __ctx.logPageDragDiagnostic?.('drop', {
        sourceId,
        targetId: row.dataset.pageId,
        position: after ? 'after' : 'before',
        effect: e.dataTransfer?.dropEffect,
        order: __ctx.list.map((page) => page.id),
      });
      clearDropMarkers();
      __ctx.reorderPage(sourceId, row.dataset.pageId, after);
    });
    __ctx.listEl.addEventListener('dragend', () => {
      const shouldRender = __ctx.nativeDragRenderPending;
      __ctx.logPageDragDiagnostic?.('dragend', {
        sourceId: __ctx.nativeDragPageId,
        dropEventReceived: !!__ctx.nativeDragDropObserved,
        dropAccepted: !!__ctx.nativeDragDropAccepted,
        renderWasDeferred: shouldRender,
        orderPending: !!__ctx.reorderPending,
        order: __ctx.list.map((page) => page.id),
      });
      __ctx.markPageDragDiagnosticCounted?.();
      __ctx.markPageDragNativeEnded?.();
      __ctx.nativeDragPageId = null;
      __ctx.nativeDragMarker = null;
      __ctx.nativeDragDropObserved = false;
      __ctx.nativeDragDropAccepted = false;
      __ctx.nativeDragRenderPending = false;
      clearDropMarkers();
      if (shouldRender) {
        __ctx.renderList();
        return;
      }
      __ctx.listEl.querySelectorAll('.dragging, .drop-before, .drop-after').forEach((el) => el.classList.remove('dragging', 'drop-before', 'drop-after'));
    });



}
