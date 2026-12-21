'use strict';

/**
 * Factory module createProjectOverlay: initialization statements (overlay-init-01).
 */

export function runOverlayInit01(__ctx) {
  
    __ctx.openId = null;
  
  
    __ctx.dom = null;
  
   // { root, builtFor, els }
    __ctx.pendingDesc = null;
  
   // { id, html } — survives project switches until flushed
    __ctx.descTimer = null;
  
  
    __ctx.descCollapsed = false;
  
  
    __ctx.tasksCollapsed = false;
  
  
    __ctx.showAllTaskComments = false;
  
  
  
    __ctx.OWNER_COLORS = ['#5b8cff', '#d97706', '#2a9d8f', '#a855f7', '#db2777', '#64748b'];
  
  
  
    __ctx.PROJECT_HISTORY_LABELS = {
      name: 'Name',
      color: 'Farbe',
      icon: 'Icon',
      description: 'Beschreibung',
      pages: 'Seiten',
      status: 'Status',
      sortOrder: 'Reihenfolge',
      created: 'Erstellt',
      deleted: 'Gelöscht',
    };
  
}
