'use strict';

/**
 * Task overlay opening, closing, rendering, and subtask draft lifecycle.
 */

export function installTaskOverlayLifecycle(__ctx) {
  
  
  function openTask(id) {
    __ctx.overlay = { id, isNew: false, sub: null };
    __ctx.render();
  }
  
  
  function isEmptySubtask(s) {
    return !s.title.trim() && !(s.note || '').trim();
  }
  
  
  function addSubtask(t) {
    if (t._draft) __ctx.promoteDraft(t); // Unteraufgabe = klare Absicht: Aufgabe jetzt anlegen
    t.subtasks = t.subtasks || [];
    const s = { id: __ctx.uid(), title: '', done: false, note: '' };
    t.subtasks.push(s);
    __ctx.afterTaskCreated(t.id, () => __ctx.api.addSubtask(t.id, s)).catch((e) => console.error('[addSubtask]', e));
    __ctx.overlay.sub = s.id;
    __ctx.render();
    __ctx.$('#sub-title')?.focus();
  }
  
  
  function closeOverlay() {
    if (__ctx.overlay) {
      const t = __ctx.getTask(__ctx.overlay.id);
      if (t && t._draft) {
        if (__ctx.isEmptyTask(t)) {
          // Everything empty: discard silently, create nothing
          __ctx.discardDraft(t);
          __ctx.overlay = null;
          __ctx.render();
          return;
        }
        // Something entered but no title -> ask
        __ctx.askConfirm(__ctx.tr('Kein Titel vergeben – Aufgabe verwerfen?'), () => {
          __ctx.discardDraft(t);
          __ctx.overlay = null;
          __ctx.render();
        }, __ctx.tr('Löschen'), __ctx.tr('Zurück'));
        return;
      }
      // Task without a title (also on creation) -> ask
      if (t && !String(t.title || '').trim()) {
        __ctx.askConfirm(__ctx.tr('Kein Titel vergeben – Aufgabe löschen?'), () => {
          __ctx.getData().tasks = __ctx.getData().tasks.filter((x) => x.id !== t.id);
          __ctx.deleteTaskRemote(t.id);
          __ctx.overlay = null;
          __ctx.render();
        }, 'Löschen', 'Zurück');
        return;
      }
      __ctx.flushMutations();
      if (t) {
        if (t.subtasks) {
          const removed = t.subtasks.filter((s) => __ctx.isEmptySubtask(s) && !s.done);
          t.subtasks = t.subtasks.filter((s) => !__ctx.isEmptySubtask(s) || s.done);
          if (!t.subtasks.length) delete t.subtasks;
          for (const s of removed) {
            __ctx.cancelMutation('sub-title:' + s.id);
            __ctx.cancelMutation('sub-note:' + s.id);
            __ctx.api.deleteSubtask(s.id).catch((e) => console.error('[deleteSubtask]', e));
          }
        }
        if (__ctx.overlay.isNew && __ctx.isEmptyTask(t)) {
          __ctx.getData().tasks = __ctx.getData().tasks.filter((x) => x.id !== t.id);
          __ctx.deleteTaskRemote(t.id);
        }
      }
      __ctx.overlay = null;
    }
    __ctx.render();
  }
  
  
  
  
  function renderOverlay() {
    if (!__ctx.overlay) {
      if (__ctx.overlayDom) { __ctx.overlayDom.root.remove(); __ctx.overlayDom = null; }
      return;
    }
    const t = __ctx.getTask(__ctx.overlay.id);
    if (!t) {
      if (__ctx.overlayDom) { __ctx.overlayDom.root.remove(); __ctx.overlayDom = null; }
      __ctx.overlay = null;
      return;
    }
    // Same window already open? -> just synchronize (no flicker)
    if (__ctx.overlayDom && __ctx.overlayDom.builtFor === t.id && document.contains(__ctx.overlayDom.root)) {
      __ctx.syncOverlay(t);
      return;
    }
    if (__ctx.overlayDom) __ctx.overlayDom.root.remove();
    __ctx.buildOverlay(t);
    __ctx.syncOverlay(t, true);
  }

  return { openTask, isEmptySubtask, addSubtask, closeOverlay, renderOverlay };
}
