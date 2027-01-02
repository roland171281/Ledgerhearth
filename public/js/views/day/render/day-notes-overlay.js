'use strict';

/**
 * Day-note state and the expandable notes overlay.
 */

/** Installs the notes overlay for the current day render. */
export function installDayNotesOverlay(__ctx, __lc) {
  
      __ctx.bindCalendarModeToggle(__lc.main, { mode: 'day', date: __lc.dateStr, setView: __ctx.setView, render: __ctx.render });
  
  
    
      __lc.day = __ctx.getData().days[__lc.dateStr] || (__ctx.getData().days[__lc.dateStr] = { notes: '' });
  
  
      __ctx.buildEditor(__ctx.$('#day-editor'), () => __lc.day.notes, (html) => {
        __lc.day.notes = html;
        __ctx.queueMutation('day-notes:' + __lc.dateStr, (opts) => __ctx.api.setDayNotes(__lc.dateStr, __lc.day.notes, opts));
      });
  
  
    
      // Notes maximize into an overlay (same pattern as the task overlay). The
      // editor DOM is moved, so toolbar, image handling and selection keep working.
      __lc.notesBody = __lc.main.querySelector('[data-card="notes"] .day-card-body');
  
  
      __lc.notesOverlay = __ctx.$('#day-notes-overlay');
  
  
      __lc.notesEditor = __ctx.$('#day-editor');
  
  
      __lc.notesExpand = __ctx.$('#day-notes-expand');
  
  
      __lc.notesMinimize = __ctx.$('#day-notes-minimize');
  
  
      __lc.openNotes = () => {
        if (!__lc.notesOverlay || !__lc.notesEditor) return;
        __lc.notesOverlay.hidden = false;
        __ctx.$('#day-notes-overlay-body').appendChild(__lc.notesEditor);
        __lc.notesOverlay.querySelector('.editor')?.focus();
      };
  
  
      __lc.closeNotes = () => {
        if (!__lc.notesOverlay || __lc.notesOverlay.hidden) return;
        __lc.notesBody.appendChild(__lc.notesEditor);
        __lc.notesOverlay.hidden = true;
        __lc.notesExpand?.focus();
      };
  
  
      __lc.notesExpand?.addEventListener('click', (e) => {
        e.stopPropagation(); // header click would collapse the card
        __lc.openNotes();
      });
  
  
      __lc.notesMinimize?.addEventListener('click', __lc.closeNotes);
  
  
      __lc.notesOverlay?.addEventListener('click', (e) => {
        if (e.target === __lc.notesOverlay) __lc.closeNotes();
      });
  
  
      __lc.notesOverlay?.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || __lc.notesOverlay.hidden) return;
        e.preventDefault();
        e.stopPropagation();
        __lc.closeNotes();
      });
  
}
