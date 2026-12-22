'use strict';

/**
 * Rich editor module: tables-actions
 */

export function installTablesActions(__ctx) {
  
  
    function runTableAction(action) {
      if (__ctx.readOnly) return;
      const ctx = __ctx.tableContextFromSelection();
      if (!ctx) { __ctx.hideTableBar(); return; }
      __ctx.ensureHistoryBase();
      __ctx.hideImgHandle();
      __ctx.closeMenu();
      __ctx.dismissPaste();
      let focusEl = null;
      if (action === 'row-add') focusEl = __ctx.addTableRow(ctx);
      else if (action === 'col-add') focusEl = __ctx.addTableColumn(ctx);
      else if (action === 'row-del') focusEl = __ctx.deleteTableRow(ctx);
      else if (action === 'col-del') focusEl = __ctx.deleteTableColumn(ctx);
      else if (action === 'table-del') focusEl = __ctx.deleteTable(ctx);
      else if (action.startsWith('cell-align-')) {
        const align = action.slice('cell-align-'.length);
        const selected = __ctx.selectedTableCells();
        const columns = new Set((selected.length ? selected : [ctx.cell]).map((cell) => [...cell.parentElement.children].indexOf(cell)));
        for (const row of ctx.table.querySelectorAll('tr')) {
          const cells = [...row.children].filter((cell) => cell.matches('th, td'));
          for (const column of columns) if (cells[column]) cells[column].setAttribute('data-align', align);
        }
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
        __ctx.updateTableBar();
        return;
      }
      else return;
      __ctx.hydrateMath(__ctx.ed);
      __ctx.applyAllTableSizing();
      __ctx.setHtml(__ctx.currentHtml());
      if (focusEl && focusEl.isConnected) {
        if (focusEl.tagName === 'P') __ctx.placeCaret(focusEl, true);
        else __ctx.placeCaretInCell(focusEl);
      }
      __ctx.commitHistory();
      __ctx.updateBlockLabel();
      if (action === 'table-del') __ctx.hideTableBar();
      else __ctx.updateTableBar();
    }
  
  
  
    function splitMarkdownTableRow(line) {
      const raw = String(line || '').trim();
      if (!raw || !raw.includes('|')) return null;
      let str = raw;
      if (str.startsWith('|')) str = str.slice(1);
      if (str.endsWith('|')) {
        let backslashes = 0;
        for (let k = str.length - 2; k >= 0 && str[k] === '\\'; k--) backslashes++;
        if (backslashes % 2 === 0) str = str.slice(0, -1);
      }
      const cells = [];
      let cur = '';
      for (let k = 0; k < str.length; k++) {
        const ch = str[k];
        if (ch === '\\' && str[k + 1] === '|') {
          cur += '|';
          k++;
          continue;
        }
        if (ch === '|') {
          cells.push(cur.trim());
          cur = '';
          continue;
        }
        cur += ch;
      }
      cells.push(cur.trim());
      return cells;
    }
  
  
    function markdownTableToHtml(text) {
      const src = String(text || '').replace(/\r\n?/g, '\n');
      const lines = src.split('\n');
      let start = 0;
      while (start < lines.length && !lines[start].trim()) start++;
      let end = lines.length;
      while (end > start && !lines[end - 1].trim()) end--;
      if (end - start < 2) return '';
      const header = __ctx.splitMarkdownTableRow(lines[start]);
      const delimiter = __ctx.splitMarkdownTableRow(lines[start + 1]);
      if (!header || !delimiter || delimiter.length !== header.length) return '';
      const aligns = delimiter.map((cell) => {
        if (!/^:?-{3,}:?$/.test(cell)) return null;
        if (cell.startsWith(':') && cell.endsWith(':')) return 'center';
        if (cell.endsWith(':')) return 'right';
        if (cell.startsWith(':')) return 'left';
        return '';
      });
      if (aligns.some((a) => a === null)) return '';
      const bodyRows = [];
      let caption = '';
      for (let i = start + 2; i < end; i++) {
        if (!lines[i].trim()) continue;
        const cap = lines[i].match(/^\s*:\s+(.*)$/);
        if (cap) { caption = cap[1].trim(); continue; }
        const cells = __ctx.splitMarkdownTableRow(lines[i]);
        if (!cells) return '';
        bodyRows.push(header.map((_, idx) => cells[idx] !== undefined ? cells[idx] : ''));
      }
      const esc = (v) => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const inline = (raw) => esc(raw)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>');
      const cellHtml = (raw, tag, idx) => {
        const a = aligns[idx] ? ` data-align="${aligns[idx]}"` : '';
        return `<${tag}${a}>${inline(raw)}</${tag}>`;
      };
      const parts = [];
      if (caption) parts.push(`<caption>${esc(caption)}</caption>`);
      parts.push(`<thead><tr>${header.map((cell, idx) => cellHtml(cell, 'th', idx)).join('')}</tr></thead>`);
      if (bodyRows.length) {
        parts.push(`<tbody>${bodyRows.map((row) => `<tr>${row.map((cell, idx) => cellHtml(cell, 'td', idx)).join('')}</tr>`).join('')}</tbody>`);
      }
      return `<table>${parts.join('')}</table>`;
    }
  
  
    function insertHtmlAsBlock(html) {
      if (__ctx.readOnly) return;
      __ctx.ensureHistoryBase();
      __ctx.hideImgHandle();
      __ctx.closeMenu();
      __ctx.dismissPaste();
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      if (!tpl.content.childNodes.length) return;
      const blockTags = new Set(['TABLE', 'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'PRE', 'BLOCKQUOTE', 'HR']);
      const frag = document.createDocumentFragment();
      let pending = [];
      const flushPending = () => {
        if (!pending.length) return;
        const meaningful = pending.some((n) => n.nodeType === 3 ? n.textContent.trim() : true);
        if (meaningful) {
          const p = document.createElement('p');
          pending.forEach((n) => p.appendChild(n));
          if (!p.textContent.trim() && !p.querySelector('br, img')) p.innerHTML = '<br>';
          frag.appendChild(p);
        }
        pending = [];
      };
      for (const node of [...tpl.content.childNodes]) {
        if (node.nodeType === 1 && blockTags.has(node.tagName)) {
          flushPending();
          frag.appendChild(node);
        } else {
          pending.push(node);
        }
      }
      flushPending();
      for (const cell of frag.querySelectorAll('th, td')) {
        const align = String(cell.getAttribute('data-align') || cell.getAttribute('align') || '').toLowerCase();
        if (['left', 'center', 'right'].includes(align)) cell.setAttribute('data-align', align);
        else cell.removeAttribute('data-align');
        cell.removeAttribute('align');
        if (!cell.childNodes.length) cell.innerHTML = '<br>';
      }
      const inserted = [...frag.childNodes];
      if (!inserted.length) return;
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
      if (isEmptyPara) top.replaceWith(frag);
      else if (top) top.parentNode.insertBefore(frag, top.nextSibling);
      else __ctx.ed.appendChild(frag);
      const last = inserted[inserted.length - 1];
      if (last && last.nodeType === 1 && last.tagName === 'TABLE') {
        const next = last.nextElementSibling;
        if (!next || next.tagName === 'TABLE') {
          const p = document.createElement('p');
          p.innerHTML = '<br>';
          last.parentNode.insertBefore(p, last.nextSibling);
        }
      }
      let caretEl = null;
      if (last && last.isConnected) {
        let n = last.nextSibling;
        while (n) {
          if (n.nodeType === 1 && n.tagName === 'P') { caretEl = n; break; }
          n = n.nextSibling;
        }
        if (!caretEl && last.nodeType === 1 && last.tagName !== 'TABLE') caretEl = last;
      }
      if (!caretEl) {
        const p = document.createElement('p');
        p.innerHTML = '<br>';
        if (last && last.parentNode) last.parentNode.insertBefore(p, last.nextSibling);
        else __ctx.ed.appendChild(p);
        caretEl = p;
      }
      __ctx.placeCaret(caretEl, true);
      __ctx.hydrateMath(__ctx.ed);
      __ctx.applyAllTableSizing();
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBlockLabel();
      __ctx.updateTableBar();
      __ctx.saveSel();
    }

  return { runTableAction, splitMarkdownTableRow, markdownTableToHtml, insertHtmlAsBlock };
}
