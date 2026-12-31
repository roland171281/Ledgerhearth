'use strict';

/**
 * Rich editor table and code toolbar actions
 */

export function installEditorToolbarActions(__ctx) {
  for (const [button, action] of [[__ctx.undoButton, __ctx.undo], [__ctx.redoButton, __ctx.redo]]) {
    button?.addEventListener('mousedown', (event) => event.preventDefault());
    button?.addEventListener('click', () => {
      if (__ctx.readOnly || button.disabled) return;
      action();
      try { __ctx.ed.focus({ preventScroll: true }); } catch { __ctx.ed.focus(); }
    });
  }

  
    __ctx.tableBarEl.addEventListener('click', (e) => {
      const bgBtn = e.target.closest('button[data-table-bg]');
      if (bgBtn) {
        const ctx = __ctx.tableContextFromSelection();
        if (!ctx || !ctx.cell || !ctx.cell.isConnected) { __ctx.hideTableBar(); return; }
        __ctx.ensureHistoryBase();
        const bg = bgBtn.dataset.tableBg || '';
        const selCells = __ctx.selectedTableCells();
        const targets = selCells.length > 1 ? selCells : [ctx.cell];
        for (const cell of targets) {
          if (!bg) cell.removeAttribute('data-bg'); else cell.setAttribute('data-bg', bg);
        }
        __ctx.closeBgMenu();
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
        __ctx.updateTableBar();
        return;
      }
      const actionBtn = e.target.closest('button[data-table-action]');
      if (!actionBtn) return;
      const action = actionBtn.dataset.tableAction;
      if (action === 'bg-menu') {
        const menu = __ctx.tableBarEl.querySelector('.table-bg-menu');
        const expanded = actionBtn.getAttribute('aria-expanded') === 'true';
        if (menu && !expanded) {
          const cur = (__ctx.tableContext && __ctx.tableContext.cell && __ctx.tableContext.cell.getAttribute('data-bg')) || '';
          menu.querySelectorAll('button[data-table-bg]').forEach((b) => {
            b.classList.toggle('active', (b.dataset.tableBg || '') === cur);
          });
        }
        if (menu) menu.hidden = expanded;
        actionBtn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
        __ctx.tableBarEl.style.overflow = expanded ? '' : 'visible';
        return;
      }
      __ctx.closeBgMenu();
      __ctx.runTableAction(action);
    });
  
  
  
    if (__ctx.codeBarEl) {
      __ctx.codeBarEl.addEventListener('mousedown', (e) => e.preventDefault());
      __ctx.codeBarEl.addEventListener('click', (e) => {
        if (__ctx.readOnly) return;
        if (e.target.closest('.code-exit-btn')) {
          __ctx.exitCodeBlock?.(__ctx.codeContext?.pre);
          return;
        }
        const opt = e.target.closest('.code-lang-opt');
        if (opt) { __ctx.chooseCodeLanguage(opt.dataset.codeLang || ''); return; }
        const btn = e.target.closest('.code-lang-btn');
        if (!btn) return;
        if (__ctx.codeLangMenuEl && !__ctx.codeLangMenuEl.hidden) __ctx.hideCodeLangMenu();
        else __ctx.openCodeLangMenu();
      });
      __ctx.codeBarEl.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && __ctx.codeLangMenuEl && !__ctx.codeLangMenuEl.hidden) {
          e.preventDefault();
          __ctx.hideCodeLangMenu();
          __ctx.ed.focus();
          __ctx.restoreSel(true);
        }
      });
    }
  
}
