'use strict';

/**
 * Initial state for the day-view factory context.
 */

export function initializeDayViewState(__ctx) {
  
    __ctx.pickerOutsideHandler = null;
  
   // Klick außerhalb schließt den Add-Picker
    __ctx.todayDoneExpanded = false;
  
   // ERLEDIGT starts collapsed in the today cockpit
    __ctx.showAllComments = false;
  
}
