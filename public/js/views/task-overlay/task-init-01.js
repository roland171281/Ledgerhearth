'use strict';

/**
 * Factory module createTaskOverlay: initialization statements (task-init-01).
 */

export function runTaskInit01(__ctx) {
  
    __ctx.overlay = null;
  
   // { id, isNew, sub }
    __ctx.overlayDom = null;
  
  
  
  /* ---------- Task history (Trac style) ---------- */
  
  __ctx.HISTORY_FIELD_LABELS = {
    title: 'Titel',
    list: 'Liste',
    done: 'Status',
    completedAt: 'Erledigt-Datum',
    waitingFor: 'Warte auf',
    due: 'Fällig',
    priority: 'Priorität',
    tags: 'Tags',
    note: 'Beschreibung',
    subtasks: 'Unteraufgaben',
    work: 'Arbeitstage/Stunden',
    created: 'Erstellt',
    deleted: 'Gelöscht',
    restored: 'Wiederhergestellt',
  };
  
}
