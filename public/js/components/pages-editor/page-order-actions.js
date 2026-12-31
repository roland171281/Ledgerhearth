'use strict';

/** Page order persistence and the keyboard drag interaction for the page rail. */

/**
 * Installs order operations on a page editor context.
 *
 * The page session owns page records and active selection. This module owns
 * temporary reorder state and persistence; it keeps page objects by identity
 * so a pending content save remains attached to its draft.
 *
 * @param {object} __ctx mounted page editor context
 * @returns {object} order methods used by the rail
 */
export function installPageOrderActions(__ctx) {
  function orderIds() { return __ctx.list.map((page) => page.id); }

  function setOrder(ids) {
    const byId = new Map(__ctx.list.map((page) => [page.id, page]));
    const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
    const included = new Set(ordered.map((page) => page.id));
    __ctx.list = [...ordered, ...__ctx.list.filter((page) => !included.has(page.id))];
    __ctx.renderList();
    __ctx.emitLocal();
  }

  function announce(message) {
    if (__ctx.orderStatusEl) __ctx.orderStatusEl.textContent = __ctx.tr(message);
  }

  function focusPage(pageId) {
    __ctx.listEl.querySelector(`.page-tab-row[data-page-id="${CSS.escape(pageId)}"] .page-tab`)?.focus();
  }
  __ctx.focusReorderPage = focusPage;

  function movePageInList(pageId, delta) {
    const from = __ctx.list.findIndex((page) => page.id === pageId);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= __ctx.list.length) return;
    [__ctx.list[from], __ctx.list[to]] = [__ctx.list[to], __ctx.list[from]];
    __ctx.renderList();
    focusPage(pageId);
  }

  async function readLatestOrder(fallback) {
    if (!__ctx.onReadOrder) return fallback;
    let ids = fallback;
    let version;
    do {
      version = __ctx.reorderUpdateGeneration || 0;
      try {
        const latest = await __ctx.onReadOrder();
        if (Array.isArray(latest)) ids = latest.map((page) => page.id);
      } catch { return ids; }
    } while (version !== (__ctx.reorderUpdateGeneration || 0));
    return ids;
  }

  function beginKeyboardReorder(pageId) {
    if (__ctx.readOnly || __ctx.reorderPending || __ctx.collectionMutationPending || __ctx.keyboardReorderId) return;
    __ctx.keyboardReorderId = pageId;
    __ctx.reorderBaselineIds = orderIds();
    announce('Seite ausgewählt. Mit Pfeiltasten verschieben, Leertaste oder Eingabetaste speichern, Escape bricht ab.');
    __ctx.renderList();
    focusPage(pageId);
  }

  async function finishKeyboardReorder(save) {
    const pageId = __ctx.keyboardReorderId;
    const baseline = __ctx.reorderBaselineIds;
    __ctx.keyboardReorderId = null;
    __ctx.reorderBaselineIds = null;
    if (!save) {
      setOrder(baseline);
      announce('Änderung der Seitenreihenfolge abgebrochen');
      focusPage(pageId);
    } else if (baseline.join('\0') !== orderIds().join('\0')) {
      announce('Seitenreihenfolge wird gespeichert');
      await persistOrder(baseline, pageId);
    } else {
      __ctx.renderList();
      announce('Seitenreihenfolge unverändert');
      focusPage(pageId);
    }
  }

  async function persistOrder(priorIds, focusId = null) {
    if (__ctx.reorderPending || __ctx.collectionMutationPending) return false;
    const focusedElement = document.activeElement;
    const restoreFocus = !!(focusId && __ctx.listEl.contains(document.activeElement));
    __ctx.reorderPending = true;
    __ctx.reorderBaselineIds = priorIds;
    __ctx.reorderNeedsRefresh = false;
    __ctx.renderList();
    let activeElementBeforeUpdate;
    let focusedPageBeforeUpdate = null;
    let succeeded = false;
    let returnedIds = orderIds();
    try {
      const result = await __ctx.onReorder(orderIds());
      returnedIds = Array.isArray(result) ? result.map((page) => page.id) : returnedIds;
      succeeded = true;
      __ctx.logPageDragDiagnostic?.('reorder-response', { ok: true, returnedOrder: returnedIds });
    } catch (err) {
      returnedIds = priorIds;
      __ctx.logPageDragDiagnostic?.('reorder-response', {
        ok: false,
        errorCode: err?.code || null,
        errorName: err?.name || 'Error',
      });
    } finally {
      if (!succeeded || __ctx.reorderNeedsRefresh) returnedIds = await readLatestOrder(returnedIds);
      activeElementBeforeUpdate = document.activeElement;
      const activeRow = activeElementBeforeUpdate?.closest?.('.page-tab-row');
      if (activeRow && __ctx.listEl.contains(activeRow)) focusedPageBeforeUpdate = activeRow.dataset.pageId;
      const restoreCapturedFocus = restoreFocus && (!activeElementBeforeUpdate ||
        activeElementBeforeUpdate === document.body || activeElementBeforeUpdate === document.documentElement ||
        activeElementBeforeUpdate === focusedElement || !activeElementBeforeUpdate.isConnected);
      setOrder(returnedIds);
      announce(succeeded ? 'Seitenreihenfolge gespeichert' : 'Seitenreihenfolge konnte nicht gespeichert werden');
      __ctx.reorderPending = false;
      __ctx.reorderNeedsRefresh = false;
      __ctx.renderList();
      __ctx.emitLocal();
      if (focusedPageBeforeUpdate) focusPage(focusedPageBeforeUpdate);
      else if (restoreCapturedFocus) focusPage(focusId);
    }
    return true;
  }

  async function reorderPage(pageId, targetId, after = false) {
    const refused = !__ctx.onReorder ? 'no-handler' : __ctx.readOnly ? 'read-only' :
      __ctx.reorderPending ? 'reorder-pending' : __ctx.collectionMutationPending ? 'collection-pending' :
        __ctx.keyboardReorderId ? 'keyboard-reorder' : pageId === targetId ? 'same-row' : null;
    if (refused) {
      __ctx.logPageDragDiagnostic?.('reorder-refused', { sourceId: pageId, targetId, position: after ? 'after' : 'before', reason: refused });
      return;
    }
    const from = __ctx.list.findIndex((page) => page.id === pageId);
    if (from < 0 || !__ctx.list.some((page) => page.id === targetId)) {
      __ctx.logPageDragDiagnostic?.('reorder-refused', { sourceId: pageId, targetId, reason: 'page-missing' });
      return;
    }
    const priorIds = orderIds();
    const [moved] = __ctx.list.splice(from, 1);
    const insertion = __ctx.list.findIndex((page) => page.id === targetId) + (after ? 1 : 0);
    __ctx.list.splice(insertion, 0, moved);
    __ctx.logPageDragDiagnostic?.('reorder-submit', {
      sourceId: pageId,
      targetId,
      position: after ? 'after' : 'before',
      submittedOrder: orderIds(),
    });
    await persistOrder(priorIds);
  }

  return { reorderPage, beginKeyboardReorder, finishKeyboardReorder, movePageInList };
}
