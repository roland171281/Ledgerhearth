'use strict';

/**
 * Rich editor module: tables-structure
 */

export function installTablesStructure(__ctx) {
  
    function addTableRow(ctx) {
      const { table, row } = ctx;
      const refCells = __ctx.directRowCells(row);
      const colCount = Math.max(1, refCells.length);
      const newRow = __ctx.createTableRow(colCount, false);
      if (row.parentElement && row.parentElement.tagName === 'THEAD') {
        const tbody = __ctx.ensureTableBody(table);
        tbody.insertBefore(newRow, tbody.firstChild);
      } else {
        row.parentNode.insertBefore(newRow, row.nextSibling);
      }
      return __ctx.directRowCells(newRow)[0] || null;
    }
  
  
    function ensureColGroup(table) {
      let cg = null;
      for (const ch of table.children) if (ch.tagName === 'COLGROUP') { cg = ch; break; }
      const colCount = Math.max(...__ctx.directTableRows(table).map((tr) => __ctx.directRowCells(tr).length), 0);
      if (!cg) {
        cg = document.createElement('colgroup');
        for (let i = 0; i < colCount; i++) cg.appendChild(document.createElement('col'));
        table.insertBefore(cg, table.firstChild);
        return cg;
      }
      const cols = [...cg.children].filter((c) => c.tagName === 'COL');
      while (cols.length < colCount) { const c = document.createElement('col'); cg.appendChild(c); cols.push(c); }
      while (cols.length > colCount) { cols.pop().remove(); }
      return cg;
    }
  
  
    function snapshotColWidths(table) {
      const cg = __ctx.ensureColGroup(table);
      const cols = [...cg.children].filter((c) => c.tagName === 'COL');
      const firstRow = __ctx.directTableRows(table)[0];
      const cells = firstRow ? __ctx.directRowCells(firstRow) : [];
      const widths = cols.map((col, i) => {
        const w = Number(col.getAttribute('data-width')) || 0;
        if (w > 0) return w;
        const cell = cells[i];
        return cell ? Math.max(40, Math.round(cell.getBoundingClientRect().width)) : 120;
      });
      cols.forEach((col, i) => {
        const w = widths[i] || 120;
        col.setAttribute('data-width', String(w));
        col.style.width = w + 'px';
      });
      table.style.tableLayout = 'fixed';
      table.style.width = widths.reduce((a,b)=>a+b,0) + 'px';
      return widths;
    }
  
  
    function setColWidth(table, colIndex, width, startWidths) {
      const cg = __ctx.ensureColGroup(table);
      const cols = [...cg.children].filter((c) => c.tagName === 'COL');
      const col = cols[colIndex];
      if (!col) return;
      const w = Math.max(40, Math.min(2000, Math.round(width)));
      col.setAttribute('data-width', String(w));
      col.style.width = w + 'px';
      // keep other columns at their snapshotted widths
      if (startWidths) {
        cols.forEach((c, i) => {
          if (i === colIndex) return;
          const sw = startWidths[i];
          if (sw) { c.setAttribute('data-width', String(sw)); c.style.width = sw + 'px'; }
        });
      }
      table.style.tableLayout = 'fixed';
      const total = cols.reduce((sum, c) => sum + (Number(c.getAttribute('data-width')) || Number(c.style.width) || 0), 0);
      if (total > 0) table.style.width = total + 'px';
    }
  
  
    function setRowHeight(row, height) {
      const h = Math.max(24, Math.min(2000, Math.round(height)));
      row.setAttribute('data-row-height', String(h));
      row.style.height = h + 'px';
      for (const cell of __ctx.directRowCells(row)) cell.style.height = h + 'px';
    }
  
  
    function applyTableSizing(table) {
      if (!table) return;
      const cg = [...table.children].find((c) => c.tagName === 'COLGROUP');
      if (cg) {
        let has = false;
        let total = 0;
        const cols = [...cg.children].filter((c)=>c.tagName==='COL');
        for (const col of cols) {
          const w = Number(col.getAttribute('data-width')) || 0;
          if (w > 0) { col.style.width = w + 'px'; has = true; total += w; }
          else col.style.width = '';
        }
        if (has) {
          table.style.tableLayout = 'fixed';
          if (total > 0) table.style.width = total + 'px';
        }
      }
      for (const tr of __ctx.directTableRows(table)) {
        const h = Number(tr.getAttribute('data-row-height')) || 0;
        if (h > 0) {
          tr.style.height = h + 'px';
          for (const cell of __ctx.directRowCells(tr)) cell.style.height = h + 'px';
        }
      }
    }
  
  
    function applyAllTableSizing() {
      for (const t of __ctx.ed.querySelectorAll('table')) __ctx.applyTableSizing(t);
    }
  
  
  
    function addTableColumn(ctx) {
      const { table, row, cell } = ctx;
      const colIndex = __ctx.directRowCells(row).indexOf(cell);
      const index = colIndex < 0 ? __ctx.directRowCells(row).length : colIndex;
      for (const tr of __ctx.directTableRows(table)) {
        const cells = __ctx.directRowCells(tr);
        const newCell = __ctx.makeTableCell(__ctx.isHeaderTableRow(tr) ? 'th' : 'td');
        if (index >= cells.length) tr.appendChild(newCell);
        else cells[index].after(newCell);
      }
      const cg = [...table.children].find((c)=>c.tagName==='COLGROUP');
      if (cg) {
        const cols=[...cg.children].filter((c)=>c.tagName==='COL');
        const col=document.createElement('col');
        // Fixed-width tables need a width for the new column before sizing is applied.
        const sized = cols.find((existing) => Number(existing.getAttribute('data-width')) > 0);
        if (sized) {
          const width = Number(cols[index]?.getAttribute('data-width')) || Number(sized.getAttribute('data-width'));
          col.setAttribute('data-width', String(width));
        }
        if (index >= cols.length) cg.appendChild(col); else cols[index].after(col);
      }
      const updated = __ctx.directRowCells(row);
      return updated[Math.min(index + 1, updated.length - 1)] || null;
    }
  
  
    function deleteTable(ctx) {
      const { table } = ctx;
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      if (table.parentNode) table.replaceWith(p);
      else __ctx.ed.appendChild(p);
      return p;
    }
  
  
    function deleteTableRow(ctx) {
      const { table, row, cell } = ctx;
      const rows = __ctx.directTableRows(table);
      if (rows.length <= 1) return __ctx.deleteTable(ctx);
      const colIndex = Math.max(0, __ctx.directRowCells(row).indexOf(cell));
      if (row.parentElement && row.parentElement.tagName === 'THEAD') {
        const next = rows[1];
        const tbody = next.parentElement;
        for (const oldCell of __ctx.directRowCells(next)) {
          const th = document.createElement('th');
          for (const attr of oldCell.attributes) th.setAttribute(attr.name, attr.value);
          th.innerHTML = oldCell.innerHTML;
          oldCell.replaceWith(th);
        }
        row.replaceWith(next);
        if (tbody && tbody.tagName === 'TBODY' && !tbody.children.length) tbody.remove();
        const nextCells = __ctx.directRowCells(next);
        return nextCells[Math.min(colIndex, nextCells.length - 1)] || null;
      }
      const rowIndex = rows.indexOf(row);
      const parent = row.parentNode;
      row.remove();
      if (parent && parent.tagName === 'TBODY' && !parent.children.length) parent.remove();
      const remaining = __ctx.directTableRows(table);
      if (!remaining.length) return __ctx.deleteTable(ctx);
      const targetRow = remaining[Math.min(rowIndex, remaining.length - 1)];
      const targetCells = __ctx.directRowCells(targetRow);
      return targetCells[Math.min(colIndex, targetCells.length - 1)] || targetCells[0] || null;
    }
  
  
    function deleteTableColumn(ctx) {
      const { table, row, cell } = ctx;
      const rows = __ctx.directTableRows(table);
      const colIndex = __ctx.directRowCells(row).indexOf(cell);
      const maxCols = rows.reduce((max, tr) => Math.max(max, __ctx.directRowCells(tr).length), 0);
      if (maxCols <= 1) return __ctx.deleteTable(ctx);
      for (const tr of rows) {
        const cells = __ctx.directRowCells(tr);
        if (cells.length <= 1) continue;
        const victim = cells[colIndex] || cells[cells.length - 1];
        if (victim) victim.remove();
      }
      const cg = [...table.children].find((c)=>c.tagName==='COLGROUP');
      if (cg) { const cols=[...cg.children].filter((c)=>c.tagName==='COL'); const victim=cols[colIndex]||cols[cols.length-1]; if(victim) victim.remove(); if(!cg.children.length) cg.remove(); }
      const remainingRows = __ctx.directTableRows(table);
      const rowIndex = Math.max(0, rows.indexOf(row));
      const targetRow = remainingRows[Math.min(rowIndex, remainingRows.length - 1)] || remainingRows[0];
      const targetCells = __ctx.directRowCells(targetRow);
      return targetCells[Math.min(Math.max(colIndex, 0), targetCells.length - 1)] || targetCells[0] || null;
    }
  
  
    function moveTableCell(cell, backward) {
      const table = cell.closest('table');
      if (!table) return;
      const rows = __ctx.directTableRows(table);
      const cells = rows.flatMap((tr) => __ctx.directRowCells(tr));
      const idx = cells.indexOf(cell);
      if (idx < 0) return;
      const targetIdx = idx + (backward ? -1 : 1);
      if (targetIdx < 0) return;
      let target = null;
      if (targetIdx >= cells.length) {
        if (backward) return;
        __ctx.ensureHistoryBase();
        const lastRow = rows[rows.length - 1];
        const colCount = Math.max(1, __ctx.directRowCells(lastRow).length);
        const newRow = __ctx.createTableRow(colCount, false);
        if (lastRow.parentElement && lastRow.parentElement.tagName === 'THEAD') {
          __ctx.ensureTableBody(table).appendChild(newRow);
        } else {
          lastRow.parentNode.insertBefore(newRow, lastRow.nextSibling);
        }
        target = __ctx.directRowCells(newRow)[0] || null;
        if (target) __ctx.placeCaretInCell(target);
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
        __ctx.updateTableBar();
        return;
      }
      target = cells[targetIdx];
      if (target) {
        __ctx.placeCaretInCell(target);
        __ctx.updateTableBar();
        __ctx.updateBlockLabel();
      }
    }

  return { addTableRow, ensureColGroup, snapshotColWidths, setColWidth, setRowHeight, applyTableSizing, applyAllTableSizing, addTableColumn, deleteTable, deleteTableRow, deleteTableColumn, moveTableCell };
}
