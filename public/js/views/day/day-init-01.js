'use strict';

/**
 * Factory module createDayView: initialization statements (day-init-01).
 */

export function runDayInit01(__ctx) {
  
    __ctx.pickerOutsideHandler = null;
  
   // Klick außerhalb schließt den Add-Picker
    __ctx.todayDoneExpanded = false;
  
   // ERLEDIGT starts collapsed in the today cockpit
    __ctx.showAllComments = false;
  
}
