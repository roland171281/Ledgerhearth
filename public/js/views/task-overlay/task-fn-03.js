'use strict';

/**
 * Factory module createTaskOverlay: functions (task-fn-03).
 */

export function installTaskFn03(__ctx) {
  
  
  // Reorder subtasks in the rail with the mouse (manual, robust under Wayland/X11)
  function makeSubDraggable(item, rail, t, s) {
    item.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('.cb, .rx')) return; // Häkchen/Löschen draggen nicht
      let active = false, ghost = null;
      const startX = e.clientX, startY = e.clientY;
      const clearMarks = () => {
        for (const x of rail.querySelectorAll('.rail-item')) x.classList.remove('drop-above', 'drop-below');
      };
      const onMove = (ev) => {
        if (!active) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
          active = true;
          __ctx.setSuppressNextClick(true);
          ghost = document.createElement('div');
          ghost.className = 'drag-ghost';
          ghost.textContent = s.title || '(ohne Titel)';
          document.body.appendChild(ghost);
          item.classList.add('dragging');
          window.getSelection()?.removeAllRanges();
        }
        ghost.style.left = (ev.clientX + 14) + 'px';
        ghost.style.top = (ev.clientY + 10) + 'px';
        clearMarks();
        const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.rail-item');
        if (hit && hit !== item && hit.dataset.sub) {
          const r = hit.getBoundingClientRect();
          const before = ev.clientY < r.top + r.height / 2;
          hit.classList.add(before ? 'drop-above' : 'drop-below');
        }
        ev.preventDefault();
      };
      const onUp = (ev) => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        ghost?.remove();
        item.classList.remove('dragging');
        clearMarks();
        if (!active) return; // normaler Klick -> Auswahl
        __ctx.setSuppressNextClick(false); // Flag nicht auf den nächsten Klick durchschleppen
        const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.rail-item');
        if (hit && hit !== item && hit.dataset.sub) {
          const r = hit.getBoundingClientRect();
          const before = ev.clientY < r.top + r.height / 2;
          const fromIdx = t.subtasks.findIndex((x) => x.id === s.id);
          let toIdx = t.subtasks.findIndex((x) => x.id === hit.dataset.sub);
          if (fromIdx >= 0 && toIdx >= 0) {
            const [moved] = t.subtasks.splice(fromIdx, 1);
            if (fromIdx < toIdx) toIdx--;
            if (!before) toIdx++;
            t.subtasks.splice(toIdx, 0, moved);
            __ctx.afterTaskCreated(t.id, () => __ctx.api.reorderSubtasks(t.id, t.subtasks.map((x) => x.id)))
              .catch((e) => console.error('[reorderSubtasks]', e));
          }
        }
        __ctx.render();
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  }
  
  
  
  // Tag editor in the overlay: chips + suggestion dropdown (one source: allTagCounts)
  
  // Synchronize without rebuilding the window: title, rail, content
  function syncOverlay(t, forceContent) {
    if (!__ctx.overlayDom || !document.contains(__ctx.overlayDom.root)) return;
    const subs = t.subtasks || [];
  
    // Update the title only when it is not currently being edited
    if (document.activeElement !== __ctx.overlayDom.titleEl && __ctx.overlayDom.titleEl.value !== t.title) {
      __ctx.overlayDom.titleEl.value = t.title;
    }
    __ctx.overlayDom.card.classList.toggle('sub-open', !!__ctx.overlay.sub);
  
    // Keep the done/waiting status and list select in sync
    __ctx.overlayDom.syncDone && __ctx.overlayDom.syncDone();
    __ctx.overlayDom.syncWait && __ctx.overlayDom.syncWait();
    __ctx.overlayDom.listSelect && __ctx.overlayDom.listSelect.update();
    __ctx.overlayDom.prioSelect && __ctx.overlayDom.prioSelect.update();
    __ctx.overlayDom.projectSelect && __ctx.overlayDom.projectSelect.update();
    if (__ctx.overlayDom.ownerField) {
      const p = (__ctx.getData().projects || []).find((x) => x.id === t.projectId);
      const show = !!t.capabilities?.transfer && !!p && (p.members || []).length > 1;
      __ctx.overlayDom.ownerField.hidden = !show;
      if (show) __ctx.overlayDom.ownerSelect && __ctx.overlayDom.ownerSelect.update();
    }
    if (__ctx.overlayDom.dueEl && document.activeElement !== __ctx.overlayDom.dueEl && __ctx.overlayDom.dueEl.value !== (t.due || '')) {
      __ctx.overlayDom.dueEl.value = t.due || '';
    }
    __ctx.overlayDom.syncDue && __ctx.overlayDom.syncDue();
  
    // Rail (small - redrawn on every sync without losing focus)
    const rail = __ctx.overlayDom.railEl;
    rail.style.display = subs.length ? '' : 'none';
    rail.innerHTML = '';
    if (subs.length) {
      // "Overview" = back to the main task (top, with a divider below)
      const ov = document.createElement('div');
      ov.className = 'rail-item overview' + (!__ctx.overlay.sub ? ' sel' : '');
      ov.innerHTML = `<span class="t"><b>${__ctx.tr('Übersicht')}</b></span>`;
      ov.onclick = () => { __ctx.overlay.sub = null; __ctx.render(); };
      rail.appendChild(ov);
      rail.insertAdjacentHTML('beforeend', `<div class="rail-sep"></div><div class="rail-label">${__ctx.tr('Unteraufgaben')}</div>`);
      const ordered = [...subs].sort((a, b) => (a.done === b.done) ? 0 : (a.done ? 1 : -1));
      for (const s of ordered) {
        const item = document.createElement('div');
        item.className = 'rail-item' + (s.done ? ' done' : '') + (__ctx.overlay.sub === s.id ? ' sel' : '');
        item.dataset.sub = s.id;
        item.innerHTML = `<span class="cb${s.done ? ' on' : ''}" title="${__ctx.tr('Unteraufgabe erledigen / wiedereröffnen')}"></span><span class="t"></span><span class="rx" title="${__ctx.tr('Unteraufgabe löschen')}">✕</span>`;
        item.querySelector('.t').textContent = s.title || __ctx.tr('(ohne Titel)');
        item.querySelector('.cb').onclick = (e) => {
          e.stopPropagation();
          s.done = !s.done;
          __ctx.afterTaskCreated(t.id, () => __ctx.api.patchSubtask(s.id, { done: s.done }))
            .catch((e) => console.error('[patchSubtask]', e));
          __ctx.render();
        };
        item.querySelector('.rx').onclick = (e) => {
          e.stopPropagation();
          t.subtasks = (t.subtasks || []).filter((x) => x.id !== s.id);
          if (__ctx.overlay.sub === s.id) __ctx.overlay.sub = null;
          __ctx.cancelMutation('sub-title:' + s.id);
          __ctx.cancelMutation('sub-note:' + s.id);
          __ctx.api.deleteSubtask(s.id).catch((e) => console.error('[deleteSubtask]', e));
          __ctx.render();
        };
        item.onclick = () => {
          if (__ctx.consumeSuppressClick()) return;
          __ctx.overlay.sub = s.id;
          __ctx.render();
        };
        __ctx.makeSubDraggable(item, rail, t, s);
        rail.appendChild(item);
      }
      const add = document.createElement('div');
      add.className = 'addsub';
      add.textContent = __ctx.tr('＋ Unteraufgabe');
      add.onclick = () => __ctx.addSubtask(t);
      rail.appendChild(add);
      const ndone = subs.filter((s) => s.done).length;
      rail.insertAdjacentHTML('beforeend', `<div class="prog">${ndone === subs.length ? __ctx.tr('Fertig? → „Erledigt" oben setzen') : __ctx.tr('{done}/{total} erledigt', { done: ndone, total: subs.length })}</div>`);
    }
  
    // Swap content only when the selection has changed
    const wantedSub = __ctx.overlay.sub || null;
    if (forceContent || __ctx.overlayDom.shownSub !== wantedSub) {
      __ctx.overlayDom.shownSub = wantedSub;
      __ctx.buildContent(t, subs.find((s) => s.id === wantedSub) || null);
    }
  }

  return { makeSubDraggable, syncOverlay };
}
