'use strict';

/** Reorder task subtasks with pointer-driven rail interactions. */

export function installTaskSubtaskReordering(__ctx) {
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
  return { makeSubDraggable };
}
