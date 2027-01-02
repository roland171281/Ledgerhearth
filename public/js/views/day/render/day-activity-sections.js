'use strict';

/**
 * Today's task groups, work-hour totals, and day-extra sections.
 */

/** Installs day activity sections for the current render. */
export function installDayActivitySections(__ctx, __lc) {
  
    
      __lc.renderTodayGroups = () => {
        const el = __ctx.$('#sec-worked');
        el.innerHTML = '';
        const groups = [
          { key: 'overdue', label: __ctx.tr('ÜBERFÄLLIG'), dot: 'danger', tasks: __lc.todayGroups.overdue },
          { key: 'due', label: __ctx.tr('HEUTE FÄLLIG'), dot: 'warn', tasks: __lc.todayGroups.dueToday },
          { key: 'working', label: __ctx.tr('IN ARBEIT'), dot: 'working', tasks: __lc.todayGroups.working },
          { key: 'worked', label: __ctx.tr('HEUTE BEARBEITET'), dot: 'worked', tasks: __lc.todayGroups.worked },
          { key: 'project', label: __ctx.tr('PROJEKTARBEIT'), dot: 'accent', tasks: __lc.worked.filter((t) => t.owned === false && t.projectId) },
          { key: 'done', label: __ctx.tr('ERLEDIGT'), dot: 'done', tasks: __lc.done },
        ];
        for (const g of groups) {
          if (!g.tasks.length) continue;
          const group = document.createElement('div');
          group.className = 'today-group';
          group.dataset.group = g.key;
          group.innerHTML = `<div class="today-group-head"><span class="today-dot ${g.dot}"></span>${g.label} (${g.tasks.length})</div>`;
          for (const t of g.tasks) {
            const isDoneGroup = g.key === 'done';
            const row = __lc.makeTaskRow(t, isDoneGroup);
            row.classList.add('today-task');
            if (g.key === 'overdue') row.classList.add('is-overdue');
            if (g.key === 'due') row.classList.add('is-due-today');
            if (g.key === 'working') row.classList.add('is-working');
            if (g.key === 'worked') row.classList.add('is-worked');
            if (g.key === 'project') row.classList.add('is-project-work');
            if (isDoneGroup) row.classList.add('is-done');
            group.appendChild(row);
          }
          el.appendChild(group);
        }
      };
  
  
    
      if (__lc.isToday) {
        __lc.renderTodayGroups();
      } else {
        __lc.fill('#sec-worked', __lc.worked, false);
        __lc.fill('#sec-done', __lc.done, true);
      }
      if (__ctx.showAllComments) __lc.renderAllComments();
  
  
    
    
    
      // Time tracking: mouse wheel = ±0.5h, typing free-form (rounded to 0.25h)
      __lc.updateHoursTotal = () => {
        const commentCountWidth = Math.max(2, ...Array.from(
          document.querySelectorAll('#sec-worked .c-count, #sec-done .c-count'),
          (el) => el.textContent.trim().length,
        ));
        __lc.main.style.setProperty('--day-comment-count-width', `${commentCountWidth}ch`);
        // Task hours total, including tasks that just got their first hour today
        // (they are not in the initial `worked` snapshot yet).
        const workedSum = __ctx.getData().tasks.reduce((sum, t) =>
          sum + ((t.workDays || []).includes(__lc.dateStr) ? __ctx.getHours(t, __lc.dateStr) : 0), 0);
        const el = __ctx.$('#worked-total');
        if (el) {
          el.hidden = !(workedSum > 0);
          el.querySelector('.hours-total-value').textContent = workedSum > 0 ? __ctx.fmtHours(workedSum).slice(0, -1) : '';
          el.setAttribute('aria-label', __ctx.tr('Summe Aufgabenstunden: {hours}', { hours: __ctx.fmtHours(workedSum) }));
        }
        // Total hours of the day (tasks + extras) - large in the day header
        const total = __ctx.dayHours(__lc.dateStr);
        const tot = __ctx.$('#day-total');
        if (tot) {
          const empty = !(total > 0);
          tot.classList.toggle('empty', empty);
          tot.innerHTML = `${empty ? '0h' : __ctx.fmtHours(total)}<small>gesamt</small>`;
        }
      };
  
  
      for (const inp of document.querySelectorAll('#sec-worked .hours-input, #sec-done .hours-input')) {
        const t = __ctx.getTask(inp.dataset.id);
        if (!t) continue;
        const setHours = (v) => {
          v = Math.max(0, Math.min(24, Math.round(v * 10) / 10));
          t.workHours = t.workHours || {};
          t.workDays = t.workDays || [];
          if (v > 0) {
            t.workHours[__lc.dateStr] = v;
            if (!t.workDays.includes(__lc.dateStr)) t.workDays.push(__lc.dateStr);
          } else {
            delete t.workHours[__lc.dateStr];
            t.workDays = t.workDays.filter((d) => d !== __lc.dateStr);
          }
          inp.value = __ctx.fmtHours(v).slice(0, -1);
          __lc.updateHoursTotal();
          __ctx.queueMutation('work:' + t.id + ':' + __lc.dateStr, (opts) =>
            __ctx.afterTaskCreated(t.id, () => v > 0
              ? __ctx.api.setWork(t.id, __lc.dateStr, v, opts)
              : __ctx.api.deleteWork(t.id, __lc.dateStr)), 150);
        };
        inp.addEventListener('wheel', (e) => {
          e.preventDefault();
          const cur = parseFloat(inp.value.replace(',', '.')) || 0;
          setHours(cur + (e.deltaY < 0 ? 0.5 : -0.5));
        }, { passive: false });
        inp.addEventListener('change', () => {
          setHours(parseFloat(inp.value.replace(',', '.')) || 0);
        });
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            setHours(parseFloat(inp.value.replace(',', '.')) || 0);
            inp.blur();
          }
        });
      }
  
  
      __lc.updateHoursTotal();
  
  
    
      // Extras (without a task): title + hours, day-local in getData().days
      __lc.getExtras = () => (__ctx.getData().days[__lc.dateStr] && __ctx.getData().days[__lc.dateStr].extras) || [];
  
  
      __lc.updateExtrasTotal = () => {
        const el = __ctx.$('#extras-total');
        const sum = __lc.getExtras().reduce((s, x) => s + (x.hours || 0), 0);
        if (el) {
          el.hidden = !(sum > 0);
          el.querySelector('.hours-total-value').textContent = sum > 0 ? __ctx.fmtHours(sum).slice(0, -1) : '';
          el.setAttribute('aria-label', __ctx.tr('Summe Sonstigesstunden: {hours}', { hours: __ctx.fmtHours(sum) }));
        }
        const cnt = __ctx.$('#extras-count');
        if (cnt) cnt.textContent = ` (${__lc.getExtras().length})`;
        // Day total (Σ in the TASKS heading) also includes "extras" - update immediately
        __lc.updateHoursTotal();
      };
  
  
      __lc.fillExtras = () => {
        const el = __ctx.$('#sec-extras');
        el.innerHTML = '';
        const extras = __lc.getExtras();
        if (!extras.length) el.innerHTML = '';
        for (const x of extras) {
          const hist = !!x.historical;
          const row = document.createElement('div');
          row.className = 'mini-task extra-row' + (hist ? ' historical' : '');
          row.innerHTML = `<span class="t"></span>
            ${x.projectId ? '<span class="extra-project"></span>' : ''}
            <span class="hours-wrap" title="${__ctx.tr('Stunden (Mausrad = ±0,5h)')}">
              <input class="hours-input extra-hours" type="text" inputmode="decimal" data-xid="${x.id}"
                     value="${__ctx.fmtHours(x.hours || 0).slice(0, -1)}" ${hist ? 'readonly' : ''} /><span class="hours-unit">h</span></span>
            <span class="day-row-actions extra-row-actions">${hist ? '<span class="day-row-action-spacer" aria-hidden="true"></span>' : '<button class="mini-x" title="' + __ctx.tr('Eintrag löschen') + '">✕</button>'}</span>`;
          const tEl = row.querySelector('.t');
          tEl.textContent = x.title;
          const projectEl = row.querySelector('.extra-project');
          if (projectEl) projectEl.innerHTML = __ctx.projectBadge?.({ projectId: x.projectId }) || '';
          const projectChip = projectEl?.querySelector('.project-chip');
          if (projectChip && __ctx.openProject) {
            projectChip.onclick = (event) => {
              event.stopPropagation();
              __ctx.openProject(x.projectId);
            };
          }
          if (hist) {
            tEl.title = __ctx.tr('Historische Arbeit an einer nicht mehr sichtbaren Aufgabe');
          } else {
            tEl.contentEditable = 'true';
            tEl.spellcheck = false;
            tEl.oninput = () => {
              x.title = tEl.textContent.trim();
              __ctx.queueMutation('extra-title:' + x.id, (opts) => __ctx.api.patchExtra(x.id, { title: x.title }, opts));
            };
            tEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); tEl.blur(); } };
            row.querySelector('.mini-x').onclick = () => {
              const dd = __ctx.getData().days[__lc.dateStr];
              dd.extras = (dd.extras || []).filter((z) => z.id !== x.id);
              if (!dd.extras.length) delete dd.extras;
              __ctx.cancelMutation('extra-title:' + x.id);
              __ctx.cancelMutation('extra-hours:' + x.id);
              __ctx.api.deleteExtra(x.id).catch((e) => console.error('[deleteExtra]', e));
              __ctx.render();
            };
          }
          el.appendChild(row);
        }
        for (const inp of el.querySelectorAll('.extra-hours')) {
          const x = __lc.getExtras().find((z) => z.id === inp.dataset.xid);
          if (!x || x.historical) continue;
          const setHours = (v) => {
            v = Math.max(0, Math.min(24, Math.round(v * 10) / 10));
            x.hours = v;
            inp.value = __ctx.fmtHours(v).slice(0, -1);
            __lc.updateExtrasTotal();
            __ctx.queueMutation('extra-hours:' + x.id, (opts) => __ctx.api.patchExtra(x.id, { hours: x.hours }, opts), 150);
          };
          inp.addEventListener('wheel', (e) => {
            e.preventDefault();
            const cur = parseFloat(inp.value.replace(',', '.')) || 0;
            setHours(cur + (e.deltaY < 0 ? 0.5 : -0.5));
          }, { passive: false });
          inp.addEventListener('change', () => {
            setHours(parseFloat(inp.value.replace(',', '.')) || 0);
          });
        }
        __lc.updateExtrasTotal();
      };
  
  
      __lc.fillExtras();
  
  
      let blurCommitTimer = null;
      __lc.addExtra = (title, input, render = true) => {
        const value = String(title || '').trim();
        if (!value) return false;
        const dateStr = __lc.dateStr;
        __ctx.getData().days[dateStr] = __ctx.getData().days[dateStr] || {};
        __ctx.getData().days[dateStr].extras = __ctx.getData().days[dateStr].extras || [];
        const ex = { id: __ctx.uid(), title: value, hours: 0, projectId: null };
        __ctx.getData().days[dateStr].extras.push(ex);
        __ctx.api.addExtra(dateStr, ex).catch((e) => console.error('[addExtra]', e));
        if (render && input?.isConnected && __ctx.$('#extra-input') === input) __lc.fillExtras();
        return true;
      };
  
  
      const extraInput = __ctx.$('#extra-input');
      let isComposing = false;
      extraInput.addEventListener('compositionstart', () => { isComposing = true; });
      extraInput.addEventListener('compositionend', () => { isComposing = false; });
      extraInput.onkeydown = (e) => {
        if (e.key === 'Escape' && !e.isComposing && !isComposing) {
          e.preventDefault();
          e.stopPropagation();
          clearTimeout(blurCommitTimer);
          blurCommitTimer = null;
          extraInput.value = '';
          return;
        }
        if (e.key === 'Enter' && !e.isComposing && !isComposing) {
          e.preventDefault();
          clearTimeout(blurCommitTimer);
          blurCommitTimer = null;
          const title = extraInput.value;
          extraInput.value = '';
          __lc.addExtra(title, extraInput);
        }
      };
      extraInput.onblur = () => {
        if (isComposing) return;
        const title = extraInput.value.trim();
        if (!title) return;
        extraInput.value = '';
        clearTimeout(blurCommitTimer);
        // Let the pointer click finish before adding a row can shift its target.
        blurCommitTimer = setTimeout(() => {
          blurCommitTimer = null;
          __lc.addExtra(title, extraInput, false);
          if (extraInput.isConnected && __ctx.$('#extra-input') === extraInput) __lc.fillExtras();
        }, 100);
      };
  
}
