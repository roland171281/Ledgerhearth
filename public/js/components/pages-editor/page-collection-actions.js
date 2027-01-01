'use strict';

/**
 * Page collection actions: replace, create and delete page records.
 */

export function installPageCollectionActions(__ctx) {
    function setPages(next) {
      const nextList = (next || []).map((p) => ({ ...p }));
      if (__ctx.nativeDragPageId) {
        __ctx.logPageDragDiagnostic?.('set-pages-during-drag', {
          sourceId: __ctx.nativeDragPageId,
          currentOrder: __ctx.list.map((page) => page.id),
          incomingOrder: nextList.map((page) => page.id),
        });
      }
      const oldById = new Map(__ctx.list.map((p) => [p.id, p]));
      const merged = nextList.map((p) => {
        const old = oldById.get(p.id);
        // Keep the local object (draft, revision base and in-flight save
        // reference) whenever this page has unsaved or in-flight changes or an
        // unresolved revision conflict. Otherwise another client's SSE update
        // would advance our revision base and silently overwrite their change.
        if (old && (__ctx.pending.has(p.id) || __ctx.chains.has(p.id) || __ctx.conflicts.has(p.id))) return old;
        return p;
      });
      const currentIds = __ctx.list.map((page) => page.id);
      const incomingIds = nextList.map((page) => page.id);
      const keyboardBaseline = __ctx.reorderBaselineIds || currentIds;
      const cancelKeyboardReorder = !!(__ctx.keyboardReorderId && incomingIds.join('\0') !== keyboardBaseline.join('\0'));
      const focusedPageId = document.activeElement?.closest?.('.page-tab-row')?.dataset.pageId;
      const restoreFocus = !!(__ctx.keyboardReorderId && focusedPageId && __ctx.listEl.contains(document.activeElement));
      if (cancelKeyboardReorder) {
        __ctx.keyboardReorderId = null;
        __ctx.reorderBaselineIds = null;
        if (__ctx.orderStatusEl) __ctx.orderStatusEl.textContent = __ctx.tr('Seitenreihenfolge wurde aktualisiert; Tastaturänderung abgebrochen');
      }
      if (__ctx.reorderPending) {
        __ctx.reorderNeedsRefresh = true;
        __ctx.reorderUpdateGeneration = (__ctx.reorderUpdateGeneration || 0) + 1;
      }
      if (__ctx.reorderPending || __ctx.keyboardReorderId) {
        const nextById = new Map(merged.map((page) => [page.id, page]));
        __ctx.list = [...currentIds.map((id) => nextById.get(id)).filter(Boolean),
          ...merged.filter((page) => !currentIds.includes(page.id))];
      } else __ctx.list = merged;
      if (!__ctx.list.some((p) => p.id === __ctx.currentId)) __ctx.currentId = __ctx.list[0]?.id || null;
      __ctx.renderList();
      const focusTargetId = __ctx.list.some((page) => page.id === focusedPageId) ? focusedPageId : __ctx.currentId;
      if (restoreFocus && focusTargetId) __ctx.focusReorderPage?.(focusTargetId);
      if (!__ctx.currentId) {
        __ctx.titleInput.value = '';
        __ctx.editor.setValue('');
        return;
      }
      __ctx.applyActive();
    }
  
  
  
    async function addPage() {
      if (!__ctx.onCreate || __ctx.readOnly || __ctx.reorderPending || __ctx.keyboardReorderId) return;
      __ctx.collectionMutationPending = true;
      __ctx.renderList();
      __ctx.addBtn.disabled = true;
      try {
        await __ctx.flushPage(__ctx.currentId);
        const page = await __ctx.onCreate();
        if (!page) return;
        if (!__ctx.list.some((item) => item.id === page.id)) __ctx.list.push({ ...page });
        __ctx.currentId = page.id;
        __ctx.renderList();
        __ctx.applyActive({ force: true });
        __ctx.emitLocal();
        __ctx.titleInput.focus();
        __ctx.titleInput.select();
      } catch (err) {
        console.error('[pages-editor add]', err);
      } finally {
        __ctx.collectionMutationPending = false;
        __ctx.renderList();
      }
    }
  
  
  
    async function removePage(page) {
      if (__ctx.readOnly || __ctx.reorderPending || __ctx.collectionMutationPending || __ctx.keyboardReorderId) return;
      __ctx.collectionMutationPending = true;
      __ctx.renderList();
      try {
        if (__ctx.onDelete) {
          const result = await __ctx.onDelete(page, __ctx.list);
          if (result === false) return;
        }
      } catch (err) {
        console.error('[pages-editor delete]', err);
        return;
      } finally {
        __ctx.collectionMutationPending = false;
        __ctx.renderList();
      }
      const cur = __ctx.pending.get(page.id);
      if (cur) { clearTimeout(cur.timer); __ctx.pending.delete(page.id); }
      __ctx.conflicts.delete(page.id);
      __ctx.list = __ctx.list.filter((p) => p.id !== page.id);
      if (__ctx.currentId === page.id) __ctx.currentId = __ctx.list[0]?.id || null;
      __ctx.renderList();
      if (__ctx.currentId) __ctx.applyActive({ force: true });
      __ctx.emitLocal();
    }

  return { setPages, addPage, removePage };
}
