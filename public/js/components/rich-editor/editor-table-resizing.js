'use strict';

/** Installs column-width and row-height resizing for editor tables. */
export function installEditorTableResizing(__ctx) {
  __ctx.tableResize = null;

  function clearTableResize() { __ctx.tableResize = null; __ctx.wrap.classList.remove('table-resizing'); }

  function hitResizeHandle(e) {
    const cell = e.target.closest ? e.target.closest('td,th') : null;
    if (!cell || !__ctx.ed.contains(cell)) return null;
    const rect = cell.getBoundingClientRect();
    const x = e.clientX, y = e.clientY;
    const edge = 5;
    const nearRight = Math.abs(x - rect.right) <= edge && y >= rect.top && y <= rect.bottom;
    const nearBottom = Math.abs(y - rect.bottom) <= edge && x >= rect.left && x <= rect.right;
    if (!nearRight && !nearBottom) return null;
    const table = cell.closest('table');
    if (!table) return null;
    const row = cell.parentElement;
    const colIndex = __ctx.directRowCells(row).indexOf(cell);
    if (nearRight && colIndex >= 0) {
      return { type:'col', table, colIndex, startX:x, startW: rect.width };
    }
    if (nearBottom) {
      return { type:'row', row, startY:y, startH: rect.height };
    }
    return null;
  }

  __ctx.ed.addEventListener('mousemove', (e) => {
    if (__ctx.tableResize) {
      if (__ctx.tableResize.type === 'col') {
        const dx = e.clientX - __ctx.tableResize.startX;
        __ctx.setColWidth(__ctx.tableResize.table, __ctx.tableResize.colIndex, __ctx.tableResize.startW + dx, __ctx.tableResize.startWidths);
      } else if (__ctx.tableResize.type === 'row') {
        const dy = e.clientY - __ctx.tableResize.startY;
        __ctx.setRowHeight(__ctx.tableResize.row, __ctx.tableResize.startH + dy);
      }
      return;
    }
    const hit = __ctx.hitResizeHandle(e);
    if (hit && hit.type === 'col') __ctx.ed.style.cursor = 'col-resize';
    else if (hit && hit.type === 'row') __ctx.ed.style.cursor = 'row-resize';
    else if (__ctx.ed.style.cursor === 'col-resize' || __ctx.ed.style.cursor === 'row-resize') __ctx.ed.style.cursor = '';
  });

  __ctx.ed.addEventListener('mousedown', (e) => {
    if (__ctx.readOnly) return;
    const hit = __ctx.hitResizeHandle(e);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    __ctx.ensureHistoryBase();
    if (hit.type === 'col') {
      hit.startWidths = __ctx.snapshotColWidths(hit.table);
      hit.startW = hit.startWidths[hit.colIndex] || hit.startW;
    }
    __ctx.tableResize = hit;
    __ctx.wrap.classList.add('table-resizing');
  });

  window.addEventListener('mousemove', (e) => {
    if (!__ctx.tableResize) return;
    if (__ctx.tableResize.type === 'col') {
      const dx = e.clientX - __ctx.tableResize.startX;
      __ctx.setColWidth(__ctx.tableResize.table, __ctx.tableResize.colIndex, __ctx.tableResize.startW + dx, __ctx.tableResize.startWidths);
    } else if (__ctx.tableResize.type === 'row') {
      const dy = e.clientY - __ctx.tableResize.startY;
      __ctx.setRowHeight(__ctx.tableResize.row, __ctx.tableResize.startH + dy);
    }
  });

  window.addEventListener('mouseup', () => {
    if (!__ctx.tableResize) return;
    __ctx.clearTableResize();
    __ctx.setHtml(__ctx.currentHtml());
    __ctx.commitHistory();
    __ctx.updateTableBar();
  });

  return { clearTableResize, hitResizeHandle };
}
