'use strict';

import { tr } from '../core/format.js';

/** Three-way calendar switcher shown in day, week and month headers. */
export function calendarModeToggleHtml(mode) {
  const button = (id, label) => `<button type="button" data-calendar-mode="${id}" class="${mode === id ? 'on' : ''}" aria-pressed="${mode === id}">${tr(label)}</button>`;
  return `<div class="view-toggle calendar-mode-toggle" role="group" aria-label="${tr('Ansicht wählen')}">
    ${button('day', 'Tagesansicht')}${button('week', 'Woche')}${button('month', 'Monat')}
  </div>`;
}

/**
 * Binds the calendar switcher. `date` is the anchor that should stay visible
 * when the user changes the mode.
 */
export function bindCalendarModeToggle(root, { mode, date, setView, render }) {
  for (const button of root.querySelectorAll('.calendar-mode-toggle [data-calendar-mode]')) {
    button.onclick = () => {
      const next = button.dataset.calendarMode;
      if (!next || next === mode) return;
      if (next === 'day') setView({ type: 'day', date });
      else setView({ type: 'week', date, mode: next });
      render();
    };
  }
}
