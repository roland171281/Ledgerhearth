'use strict';

/**
 * Rich editor module: tables-ui
 */

export function installTablesUi(__ctx) {
  
    function buildTablePicker() {
      if (!__ctx.tablePickerEl) return;
      const grid = __ctx.tablePickerEl.querySelector('.table-picker-grid');
      const label = __ctx.tablePickerEl.querySelector('.table-picker-label');
      grid.innerHTML = '';
      grid.style.gridTemplateColumns = `repeat(${__ctx.PICKER_MAX}, 18px)`;
      for (let r = 1; r <= __ctx.PICKER_MAX; r++) {
        for (let c = 1; c <= __ctx.PICKER_MAX; c++) {
          const cell = document.createElement('button');
          cell.type = 'button';
          cell.className = 'table-picker-cell';
          cell.dataset.row = String(r);
          cell.dataset.col = String(c);
          grid.appendChild(cell);
        }
      }
      const paint = (rr, cc) => {
        for (const el of grid.querySelectorAll('.table-picker-cell')) {
          const on = Number(el.dataset.row) <= rr && Number(el.dataset.col) <= cc;
          el.classList.toggle('on', on);
        }
        label.textContent = rr && cc ? `${rr} × ${cc}` : __ctx.tr('Tabelle');
      };
      grid.onmouseover = (e) => { const b=e.target.closest('.table-picker-cell'); if(b) paint(+b.dataset.row,+b.dataset.col); };
      grid.onmousedown = (e) => { const b=e.target.closest('.table-picker-cell'); if(!b) return; e.preventDefault(); __ctx.hideTablePicker(); __ctx.ed.focus(); __ctx.restoreSel(true); __ctx.insertTable(+b.dataset.row,+b.dataset.col); };
      grid.onmouseleave = () => paint(0,0);
      paint(0,0);
    }
  
  
    function showTablePicker() {
      if (!__ctx.tablePickerEl) { __ctx.insertTable(3,3); return; }
      __ctx.buildTablePicker();
      __ctx.ensurePositioned();
      const wr = __ctx.wrap.getBoundingClientRect();
      let left = 16, top = 60;
      try { const sel = window.getSelection(); if (sel && sel.rangeCount) { const r = sel.getRangeAt(0).getBoundingClientRect(); if (r && (r.width||r.height)) { left=r.left-wr.left; top=r.bottom-wr.top+8; } } } catch {}
      __ctx.tablePickerEl.style.left = Math.max(8, Math.min(left, wr.width - 220)) + 'px';
      __ctx.tablePickerEl.style.top = Math.max(8, top) + 'px';
      __ctx.tablePickerEl.hidden = false;
    }
  
  
    function hideTablePicker() { if (__ctx.tablePickerEl) __ctx.tablePickerEl.hidden = true; }
  
  
    function hideTableBar() {
      __ctx.tableContext = null;
      if (__ctx.tableBarEl) {
        __ctx.tableBarEl.hidden = true;
        const menu = __ctx.tableBarEl.querySelector('.table-bg-menu');
        const btn = __ctx.tableBarEl.querySelector('.table-bg-btn');
        if (menu) menu.hidden = true;
        if (btn) btn.setAttribute('aria-expanded', 'false');
        __ctx.tableBarEl.style.overflow = '';
      }
    }
  
  
    function positionTableBar() {
      if (!__ctx.tableContext || !__ctx.tableContext.table || !__ctx.tableContext.table.isConnected) {
        __ctx.hideTableBar();
        return;
      }
      __ctx.ensurePositioned();
      const rect = __ctx.tableContext.table.getBoundingClientRect();
      const wr = __ctx.wrap.getBoundingClientRect();
      const bw = __ctx.tableBarEl.offsetWidth || 420;
      const bh = __ctx.tableBarEl.offsetHeight || 34;
      let left = rect.right - wr.left - bw;
      if (left < 8) left = Math.max(8, rect.left - wr.left);
      if (left + bw > wr.width - 8) left = Math.max(8, wr.width - bw - 8);
      let top = rect.top - wr.top - bh - 6;
      if (top < 8) top = rect.bottom - wr.top + 6;
      __ctx.tableBarEl.style.left = Math.max(8, left) + 'px';
      __ctx.tableBarEl.style.top = Math.max(8, top) + 'px';
    }
  
  
    function updateTableBar() {
      if (__ctx.readOnly || !__ctx.tableBarEl) { __ctx.hideTableBar(); return; }
      const cell = __ctx.selectedTableCellFromSelection();
      if (!cell) { __ctx.hideTableBar(); return; }
      const table = cell.closest('table');
      if (!table || !__ctx.ed.contains(table)) { __ctx.hideTableBar(); return; }
      __ctx.tableContext = { cell, table, row: cell.parentElement };
      const currentAlign = cell.getAttribute('data-align') || 'left';
      for (const button of __ctx.tableBarEl.querySelectorAll('button[data-table-action^="cell-align-"]')) {
        button.classList.toggle('active', button.dataset.tableAction === `cell-align-${currentAlign}`);
      }
      __ctx.tableBarEl.hidden = false;
      __ctx.positionTableBar();
    }

  return { buildTablePicker, showTablePicker, hideTablePicker, hideTableBar, positionTableBar, updateTableBar };
}
