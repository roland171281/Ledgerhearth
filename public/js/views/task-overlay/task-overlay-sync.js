'use strict';

/** Synchronize task overlay controls, subtask rail, and selected content. */

export function installTaskOverlaySync(__ctx) {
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

  return { syncOverlay };
}
