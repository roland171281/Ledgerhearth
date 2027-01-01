'use strict';

/**
 * Day-view layout, task rows, and primary task sections.
 */

/** Installs the day layout and task-row rendering helpers. */
export function installDayViewLayout(__ctx, __lc) {
  
      __lc.isToday = __lc.dateStr === __ctx.todayStr();
  
  
      __lc.todayGroups = __lc.isToday ? __ctx.selectToday(__ctx.getData().tasks.filter((t) => t.owned !== false), __lc.dateStr) : null;
  
  
      const __destructure0 = __ctx.dayTasks(__lc.dateStr);
  __lc.done = __destructure0["done"];
  __lc.worked = __destructure0["worked"];
  
  
      __lc.d = new Date(__lc.dateStr + 'T12:00:00');
  
  
      __lc.prev = __ctx.localDateStr(new Date(__lc.d.getTime() - 864e5));
  
  
      __lc.next = __ctx.localDateStr(new Date(__lc.d.getTime() + 864e5));
  
  
    
      __lc.main.innerHTML = `
        <div class="day-head">
          <button class="day-nav" id="d-prev">‹</button>
          <div>
            <h1>${__lc.isToday ? __ctx.tr('Heute · ') : ''}${new Intl.DateTimeFormat(__ctx.i18n.getLocale(), { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(__lc.d)}</h1>
            <div class="subtitle">${__ctx.tr('{done} erledigt · {worked} bearbeitet', { done: __lc.done.length, worked: __lc.worked.length + ((__ctx.getData().days[__lc.dateStr] || {}).extras || []).length })}</div>
          </div>
          <button class="day-nav" id="d-next">›</button>
          <span class="day-head-spacer"></span>
          ${__ctx.calendarModeToggleHtml('day')}
          <span class="day-total" id="day-total" title="${__ctx.tr('Gesamtstunden an diesem Tag (Aufgaben + Sonstiges)')}"></span>
        </div>
    
        <section class="day-card dc-work" data-card="work">
          <div class="day-card-head" role="button" tabindex="0">
            <span class="dc-chev" aria-hidden="true">▾</span>
            <h3>${__ctx.iconSvg('wrench', 'icon-working section-icon')}<span>${__ctx.tr('AUFGABEN')}</span><span class="day-inline-count"> (${__lc.isToday ? __lc.todayGroups.total + __lc.done.length : __lc.worked.length})</span></h3>
            <span class="dc-spacer"></span>
            <button type="button" class="pill comments-toggle${__ctx.showAllComments ? ' active' : ''}${__lc.countCommentTasks() === 0 ? ' empty' : ''}" id="day-comments-toggle" aria-pressed="${__ctx.showAllComments}" title="${__ctx.tr('Alle Kommentare ein-/ausblenden')}">${__ctx.iconSvg('message-square', 'icon-comments button-icon')} ${__ctx.tr('Kommentare')}<span class="comments-toggle-count">${__lc.countCommentTasks()}</span></button>
          </div>
          <div class="day-card-body">
            <div id="sec-worked"></div>
            <div class="add-work-row day-total-row">
              <div class="add-picker" id="add-picker">
                <button class="add-toggle" id="add-toggle">${__ctx.tr('+ Aufgabe zu diesem Tag hinzufügen …')}</button>
                <div class="add-panel" id="add-panel" style="display:none">
                  <input id="add-search" placeholder="${__ctx.tr('Suchen …')}" autocomplete="off" spellcheck="false" />
                  <div id="add-groups"></div>
                </div>
              </div>
              <span class="day-total-spacer"></span>
              <span class="hours-wrap day-hours-total" id="worked-total" role="group" aria-label="${__ctx.tr('Summe Aufgabenstunden')}" hidden><span class="hours-total-value"></span><span class="hours-unit">h</span></span>
              <span class="day-row-actions task-total-actions" aria-hidden="true"><span class="c-btn"><span class="c-count"></span></span><span class="mini-x">✕</span></span>
            </div>
          </div>
        </section>
        <section class="day-card dc-extras" data-card="extras">
          <div class="day-card-head" role="button" tabindex="0">
            <span class="dc-chev" aria-hidden="true">▾</span>
            <h3>${__ctx.iconSvg('globe', 'icon-overview section-icon')}<span>${__ctx.tr('SONSTIGES')}</span><span class="day-inline-count" id="extras-count"> (${((__ctx.getData().days[__lc.dateStr] || {}).extras || []).length})</span></h3>
            <span class="dc-spacer"></span>
          </div>
          <div class="day-card-body">
            <div id="sec-extras"></div>
            <div class="add-extra-row">
              <input id="extra-input" placeholder="${__ctx.tr('Was war es? z.B. SCRUM RETRO, Meeting, Support … (Enter)')}" />
              <input id="extra-hours" type="number" min="0" max="24" step="0.25" value="0" aria-label="${__ctx.tr('Dauer (Stunden)')}" />
              <button id="extra-add">${__ctx.tr('+ Eintrag')}</button>
            </div>
            <div class="day-total-row extra-total-row">
              <div class="add-picker project-time-picker">
              <button type="button" class="add-toggle" id="project-time-toggle">${__ctx.tr('+ Projekt zu diesem Tag hinzufügen …')}</button>
              <div class="add-panel" id="project-time-panel" style="display:none">
                <input id="project-time-search" placeholder="${__ctx.tr('Projekte suchen …')}" autocomplete="off" spellcheck="false" />
                <div id="project-time-list"></div>
              </div>
              </div>
              <span class="day-total-spacer"></span>
              <span class="hours-wrap day-hours-total" id="extras-total" role="group" aria-label="${__ctx.tr('Summe Sonstigesstunden')}" hidden><span class="hours-total-value"></span><span class="hours-unit">h</span></span>
              <span class="day-row-actions extra-row-actions" aria-hidden="true"><span class="mini-x">✕</span></span>
            </div>
          </div>
        </section>
        <section class="day-card dc-notes" data-card="notes">
          <div class="day-card-head" role="button" tabindex="0">
            <span class="dc-chev" aria-hidden="true">▾</span>
            <h3>${__ctx.iconSvg('file-text', 'icon-notes section-icon')}${__ctx.tr('Notizen zum Tag')}</h3>
            <span class="dc-spacer"></span>
            <button class="notes-head-btn" id="day-notes-expand" data-testid="notes-expand" title="${__ctx.tr('Notizen maximieren')}" aria-label="${__ctx.tr('Notizen maximieren')}">${__ctx.iconSvg('maximize-2')}</button>
          </div>
          <div class="day-card-body">
            <div id="day-editor"></div>
          </div>
        </section>
        ${__lc.isToday ? '' : `<section class="day-card dc-done" data-card="done">
          <div class="day-card-head" role="button" tabindex="0">
            <span class="dc-chev" aria-hidden="true">▾</span>
            <h3>${__ctx.iconSvg('circle-check', 'icon-done section-icon')}<span>${__ctx.tr('Erledigt an diesem Tag')}</span><span class="day-inline-count"> (${__lc.done.length})</span></h3>
            <span class="dc-spacer"></span>
          </div>
          <div class="day-card-body">
            <div id="sec-done"></div>
          </div>
        </section>`}
        <div class="overlay-backdrop" id="day-notes-overlay" data-testid="notes-overlay" hidden>
          <div class="overlay-card notes-overlay-card">
            <div class="overlay-head">
              <h3>${__ctx.iconSvg('file-text', 'icon-notes section-icon')}${__ctx.tr('Notizen zum Tag')}</h3>
              <span class="spacer"></span>
              <button class="notes-head-btn" id="day-notes-minimize" data-testid="notes-minimize" title="${__ctx.tr('Notizen verkleinern')}" aria-label="${__ctx.tr('Notizen verkleinern')}">${__ctx.iconSvg('minimize-2')}</button>
            </div>
            <div class="notes-overlay-body" id="day-notes-overlay-body"></div>
          </div>
        </div>
      `;
  
  
    
      // Expand/collapse cards (state survives re-renders)
      for (const head of __lc.main.querySelectorAll('.day-card-head')) {
        const card = head.parentElement;
        const id = card.dataset.card;
        const isDoneCard = id === 'done';
        const apply = () => {
          const collapsed = isDoneCard && __lc.isToday ? !__ctx.todayDoneExpanded : __ctx.collapsedDayCards.has(id);
          card.classList.toggle('collapsed', collapsed);
          head.setAttribute('aria-expanded', String(!collapsed));
        };
        apply();
        const toggle = () => {
          if (isDoneCard && __lc.isToday) __ctx.todayDoneExpanded = !__ctx.todayDoneExpanded;
          else if (__ctx.collapsedDayCards.has(id)) __ctx.collapsedDayCards.delete(id);
          else __ctx.collapsedDayCards.add(id);
          apply();
        };
        head.onclick = toggle;
        head.onkeydown = (e) => {
          if (e.target !== head) return; // nested buttons (e.g. notes maximize) keep their own keys
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
        };
      }
  
  
    
      __lc.commentsToggle = __ctx.$('#day-comments-toggle');
  
  
      __lc.commentsToggle?.addEventListener('click', (e) => {
        e.stopPropagation();
        __ctx.showAllComments = !__ctx.showAllComments;
        __lc.commentsToggle.classList.toggle('active', __ctx.showAllComments);
        __lc.commentsToggle.setAttribute('aria-pressed', String(__ctx.showAllComments));
        __lc.renderAllComments();
      });
  
  
    
      __lc.makeTaskRow = (t, isDone) => {
        const row = document.createElement('div');
        row.className = 'mini-task' + (t.done ? ' done' : '');
        if (isDone) row.classList.add('is-done');
        row.dataset.taskId = t.id;
        const stamp = isDone && t.completedAt ? `<span class="stamp">${__ctx.fmtTime(t.completedAt)}</span>`
          : `<span class="stamp">in ${__ctx.LISTS.find((l) => l.id === t.list)?.name || t.list}</span>`;
        const due = __ctx.dueBadge(t, { compact: true });
        // Also done tasks need an hours field: a task may be completed before its
        // time is recorded, and it then only appears in the ERLEDIGT section.
        const hours = `<span class="hours-wrap" title="${__ctx.tr('Stunden an diesem Tag (Mausrad = ±0,5h)')}">
          <input class="hours-input" type="text" inputmode="decimal" data-id="${t.id}" data-date="${__lc.dateStr}"
                 value="${__ctx.fmtHours(__ctx.getHours(t, __lc.dateStr)).slice(0, -1)}" /><span class="hours-unit">h</span></span>`;
        const cCount = (t.comments || []).filter((c) => c.createdAt.startsWith(__lc.dateStr)).length;
        // Done tasks keep their comments too: the button also reserves the same
        // width as open rows so the hours inputs stay aligned.
        const cBtn = `<button class="c-btn${cCount ? ' has-comments' : ''}" title="${__ctx.tr('Kommentare an diesem Tag')}" aria-label="${__ctx.tr('Kommentare an diesem Tag')}">${__ctx.iconSvg('message-square', 'icon-comments button-icon')}<span class="c-count">${cCount || ''}</span></button>`;
        const subsBadge = __ctx.subBadge(t);
        const projBadge = __ctx.projectBadge ? __ctx.projectBadge(t, true) : ''; // compact dot: HEUTE rows stay compact
        // Keep the due badge directly left of the hours input, even when subtasks are present.
        row.innerHTML = `<span class="t"></span>${projBadge}${stamp}${subsBadge}${due.html}${hours}<span class="day-row-actions">${cBtn}<button class="mini-x" title="${__ctx.tr('Aus diesem Tag ausblenden')}">✕</button></span>`;
        row.querySelector('.t').textContent = t.title;
        row.querySelector('.mini-x').onclick = (e) => {
          e.stopPropagation();
          __ctx.toggleWorkDay(t, __lc.dateStr, false);
          __ctx.render();
        };
        // Do not treat input fields in the row as a drag/click on the task
        row.querySelector('.hours-input')?.addEventListener('mousedown', (e) => e.stopPropagation());
        row.querySelector('.hours-input')?.addEventListener('click', (e) => e.stopPropagation());
        // Expand/collapse the selected day's comments inline
        row.querySelector('.c-btn')?.addEventListener('click', (e) => {
          e.stopPropagation();
          const old = row.parentElement.querySelector('.mini-comments[data-for="' + t.id + '"]');
          if (old) { old.remove(); row.querySelector('.c-btn')?.classList.remove('active'); return; }
          __lc.openCommentPanel(row, t);
        });
        row.onclick = () => {
          if (__ctx.consumeSuppressClick()) return;
          __ctx.openTask(t.id);
        };
        __ctx.makeDraggable(row, t);
        return row;
      };
  
  
    
      __lc.fill = (elId, arr, isDone) => {
        const el = __ctx.$(elId);
        el.innerHTML = '';
        for (const t of arr) el.appendChild(__lc.makeTaskRow(t, isDone));
      };
  
}
