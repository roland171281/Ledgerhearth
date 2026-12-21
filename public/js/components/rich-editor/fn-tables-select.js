'use strict';

/**
 * Rich editor module: tables-select
 */

export function installTablesSelect(__ctx) {
  
  
    /* ---------- Tables ---------- */
    function closestTableCell(node) {
      if (!node) return null;
      if (node.nodeType === 3) node = node.parentElement;
      if (!node || !node.closest) return null;
      const cell = node.closest('td, th');
      return cell && __ctx.ed.contains(cell) ? cell : null;
    }
  
  
    function selectedTableCellFromSelection() {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return null;
      const range = sel.getRangeAt(0);
      if (!__ctx.selValid(range)) return null;
      return __ctx.closestTableCell(range.startContainer);
    }
  
  
    function selectedTableCell() {
      return __ctx.selectedTableCellFromSelection() ||
        (__ctx.selValid(__ctx.savedRange) ? __ctx.closestTableCell(__ctx.savedRange.startContainer) : null);
    }
  
  
    function directTableRows(table) {
      const rows = [];
      for (const ch of table ? table.children : []) {
        if (ch.tagName === 'TR') rows.push(ch);
        else if (ch.tagName === 'THEAD' || ch.tagName === 'TBODY' || ch.tagName === 'TFOOT') {
          for (const tr of ch.children) if (tr.tagName === 'TR') rows.push(tr);
        }
      }
      return rows;
    }
  
  
    function directRowCells(tr) {
      return tr ? [...tr.children].filter((c) => c.tagName === 'TD' || c.tagName === 'TH') : [];
    }
  
  
    function isHeaderTableRow(tr) {
      if (!tr) return false;
      if (tr.parentElement && tr.parentElement.tagName === 'THEAD') return true;
      const cells = __ctx.directRowCells(tr);
      return cells.length > 0 && cells.every((c) => c.tagName === 'TH');
    }
  
  
    function selectedTableCells() {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return [];
      const r = sel.getRangeAt(0);
      if (r.collapsed) {
        const c = __ctx.selectedTableCellFromSelection();
        return c ? [c] : [];
      }
      const cells = [];
      for (const cell of __ctx.ed.querySelectorAll('td,th')) {
        try { if (r.intersectsNode(cell)) cells.push(cell); } catch {}
      }
      return cells;
    }
  
  
    function makeTableCell(tag) {
      const cell = document.createElement(tag === 'th' ? 'th' : 'td');
      cell.innerHTML = '<br>';
      return cell;
    }
  
  
    function placeCaretInCell(cell) {
      if (!cell || !cell.isConnected) return;
      __ctx.ed.focus();
      if (!cell.firstChild) cell.appendChild(document.createElement('br'));
      const r = document.createRange();
      if (cell.childNodes.length === 1 && cell.firstChild.nodeName === 'BR') {
        r.setStart(cell, 0);
        r.collapse(true);
      } else {
        r.selectNodeContents(cell);
        r.collapse(false);
      }
      const s = window.getSelection();
      if (s) { s.removeAllRanges(); s.addRange(r); }
      __ctx.saveSel();
    }
  
  
    function tableContextFromSelection() {
      const cell = __ctx.selectedTableCell();
      if (!cell) return null;
      const table = cell.closest('table');
      if (!table || !__ctx.ed.contains(table)) return null;
      return { cell, table, row: cell.parentElement };
    }
  
  
    function ensureTableBody(table) {
      for (const ch of table.children) if (ch.tagName === 'TBODY') return ch;
      const tbody = document.createElement('tbody');
      table.appendChild(tbody);
      return tbody;
    }
  
  
    function createTableRow(cellCount, header) {
      const tr = document.createElement('tr');
      for (let i = 0; i < cellCount; i++) tr.appendChild(__ctx.makeTableCell(header ? 'th' : 'td'));
      return tr;
    }
  
  
    function insertTable(rows = 3, cols = 3) {
      if (__ctx.readOnly) return;
      __ctx.ed.focus();
      __ctx.restoreSel(true);
      __ctx.ensureHistoryBase();
      __ctx.hideImgHandle();
      __ctx.closeMenu();
      __ctx.dismissPaste();
      const table = document.createElement('table');
      const colgroup = document.createElement('colgroup');
      const defaultW = 160;
      for (let c = 0; c < cols; c++) {
        const col = document.createElement('col');
        col.setAttribute('data-width', String(defaultW));
        col.style.width = defaultW + 'px';
        colgroup.appendChild(col);
      }
      table.appendChild(colgroup);
      table.style.tableLayout = 'fixed';
      table.style.width = (defaultW * cols) + 'px';
      const thead = document.createElement('thead');
      thead.appendChild(__ctx.createTableRow(cols, true));
      table.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (let r = 1; r < rows; r++) tbody.appendChild(__ctx.createTableRow(cols, false));
      if (tbody.children.length) table.appendChild(tbody);
  
      const sel = window.getSelection();
      const range = sel && sel.rangeCount && __ctx.selValid(sel.getRangeAt(0)) ? sel.getRangeAt(0) : null;
      let top = null;
      if (range) {
        let n = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
        const tableAncestor = n && n.closest ? n.closest('table') : null;
        if (tableAncestor && __ctx.ed.contains(tableAncestor)) top = tableAncestor;
        else {
          while (n && n.parentElement && n.parentElement !== __ctx.ed) n = n.parentElement;
          if (n && n.parentElement === __ctx.ed) top = n;
        }
      }
      const isEmptyPara = top && top.tagName === 'P' && !top.textContent.trim() &&
        !top.querySelector('img, hr, table, [data-math]');
      if (isEmptyPara) top.replaceWith(table);
      else if (top) top.parentNode.insertBefore(table, top.nextSibling);
      else __ctx.ed.appendChild(table);
      const next = table.nextElementSibling;
      if (!next || next.tagName === 'TABLE') {
        const p = document.createElement('p');
        p.innerHTML = '<br>';
        table.parentNode.insertBefore(p, table.nextSibling);
      }
      const firstCell = table.querySelector('th, td');
      if (firstCell) __ctx.placeCaretInCell(firstCell);
      __ctx.hydrateMath(__ctx.ed);
      __ctx.applyAllTableSizing();
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBlockLabel();
      __ctx.updateTableBar();
    }

  return { closestTableCell, selectedTableCellFromSelection, selectedTableCell, directTableRows, directRowCells, isHeaderTableRow, selectedTableCells, makeTableCell, placeCaretInCell, tableContextFromSelection, ensureTableBody, createTableRow, insertTable };
}
