'use strict';

/**
 * Page collection actions: replace, create and delete page records.
 */

export function installPageCollectionActions(__ctx) {
  
  
    function setPages(next) {
      const nextList = (next || []).map((p) => ({ ...p }));
      const oldById = new Map(__ctx.list.map((p) => [p.id, p]));
      __ctx.list = nextList.map((p) => {
        const old = oldById.get(p.id);
        // Keep the local object (draft, revision base and in-flight save
        // reference) whenever this page has unsaved or in-flight changes or an
        // unresolved revision conflict. Otherwise another client's SSE update
        // would advance our revision base and silently overwrite their change.
        if (old && (__ctx.pending.has(p.id) || __ctx.chains.has(p.id) || __ctx.conflicts.has(p.id))) return old;
        return p;
      });
      if (!__ctx.list.some((p) => p.id === __ctx.currentId)) __ctx.currentId = __ctx.list[0]?.id || null;
      __ctx.renderList();
      if (!__ctx.currentId) {
        __ctx.titleInput.value = '';
        __ctx.editor.setValue('');
        return;
      }
      __ctx.applyActive();
    }
  
  
  
    async function addPage() {
      if (!__ctx.onCreate || __ctx.readOnly) return;
      await __ctx.flushPage(__ctx.currentId);
      __ctx.addBtn.disabled = true;
      try {
        const page = await __ctx.onCreate();
        if (!page) return;
        __ctx.list.push({ ...page });
        __ctx.currentId = page.id;
        __ctx.renderList();
        __ctx.applyActive({ force: true });
        __ctx.emitLocal();
        __ctx.titleInput.focus();
        __ctx.titleInput.select();
      } catch (err) {
        console.error('[pages-editor add]', err);
      } finally {
        __ctx.addBtn.disabled = false;
      }
    }
  
  
  
    async function removePage(page) {
      let ok = true;
      if (__ctx.onDelete) {
        try {
          const result = await __ctx.onDelete(page, __ctx.list);
          if (result === false) return;
          if (result === undefined) ok = true;
        } catch (err) {
          console.error('[pages-editor delete]', err);
          return;
        }
      }
      if (!ok) return;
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
