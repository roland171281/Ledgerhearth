'use strict';

/**
 * Rich editor command, paste, and popup state
 */

export function installEditorCommandAndPopupState(__ctx) {
  
  
    __ctx.CMD = {
      p:          { id: 'p',          ico: '¶',   label: __ctx.tr('Absatz'),               hint: __ctx.tr('Text'),    aliases: ['text', 'paragraph', 'absatz'] },
      h1:         { id: 'h1',         ico: 'H1',  label: __ctx.tr('Überschrift 1'),        hint: '#',           aliases: ['heading', 'titel', 'überschrift'] },
      h2:         { id: 'h2',         ico: 'H2',  label: __ctx.tr('Überschrift 2'),        hint: '##',          aliases: ['heading', 'titel', 'überschrift'] },
      h3:         { id: 'h3',         ico: 'H3',  label: __ctx.tr('Überschrift 3'),        hint: '###',         aliases: ['heading', 'titel', 'überschrift'] },
      'align-left': { id: 'align-left', ico: '⇤', label: __ctx.tr('Links ausrichten'), aliases: ['absatz', 'textausrichtung'] },
      'align-center': { id: 'align-center', ico: '↔', label: __ctx.tr('Zentriert ausrichten'), aliases: ['absatz', 'textausrichtung'] },
      'align-right': { id: 'align-right', ico: '⇥', label: __ctx.tr('Rechts ausrichten'), aliases: ['absatz', 'textausrichtung'] },
      'align-justify': { id: 'align-justify', ico: '☰', label: __ctx.tr('Blocksatz'), aliases: ['absatz', 'textausrichtung'] },
      'indent-more': { id: 'indent-more', ico: '→', label: __ctx.tr('Einzug vergrößern'), aliases: ['absatz', 'einzug'] },
      'indent-less': { id: 'indent-less', ico: '←', label: __ctx.tr('Einzug verkleinern'), aliases: ['absatz', 'einzug'] },
      quote:      { id: 'quote',      ico: '„',   label: __ctx.tr('Zitat'),                hint: '>',           aliases: ['blockquote', 'quote'] },
      calloutInfo:     { id: 'calloutInfo',     ico: 'i', label: __ctx.tr('Hinweis'),      hint: ':::', aliases: ['callout', 'hinweis', 'info'] },
      calloutWarn:     { id: 'calloutWarn',     ico: '!', label: __ctx.tr('Warnung'),      hint: ':::', aliases: ['callout', 'warnung', 'warning', 'achtung'] },
      calloutDecision: { id: 'calloutDecision', ico: '◈', label: __ctx.tr('Entscheidung'), hint: ':::', aliases: ['callout', 'entscheidung', 'decision', 'adr'] },
      ul:         { id: 'ul',         ico: '•',   label: __ctx.tr('Aufzählung'),           hint: '-',           aliases: ['liste', 'bullets', 'list'] },
      ol:         { id: 'ol',         ico: '1.',  label: __ctx.tr('Nummerierte Liste'),    hint: '1.',          aliases: ['liste', 'numbered', 'list'] },
      check:      { id: 'check',      ico: '☑',   label: __ctx.tr('Checkliste'),           hint: '[]',          aliases: ['todo', 'aufgaben', 'checklist'] },
      code:       { id: 'code',       ico: '</>', label: __ctx.tr('Code-Block'),           hint: '```',         aliases: ['code', 'pre', 'codeblock'] },
      hr:         { id: 'hr',         ico: '―',   label: __ctx.tr('Trennlinie'),           hint: '---',         aliases: ['linie', 'divider', 'line'] },
      link:       { id: 'link',       ico: '↗',   label: __ctx.tr('Externer Link'),      aliases: ['link', 'url', 'verweis'] },
      'link-internal': { id: 'link-internal', ico: '↪', label: __ctx.tr('Interner Link'), aliases: ['link', 'intern', 'verweis'] },
      image:      { id: 'image',      ico: '▣',   label: __ctx.tr('Bild einfügen'),        aliases: ['foto', 'image', 'picture'] },
      math:       { id: 'math',       ico: '∑',   label: __ctx.tr('Formel'),               hint: '$…$', aliases: ['formel', 'math', 'mathe', 'latex', 'gleichung'] },
      mathblock:  { id: 'mathblock',  ico: '∑',   label: __ctx.tr('Formelblock'),          hint: '$$…$$', aliases: ['formelblock', 'formel', 'math', 'latex', 'gleichung'] },
      table:      { id: 'table',      ico: '▦',   label: __ctx.tr('Tabelle'),              hint: '3×3', aliases: ['tabelle', 'table', 'raster'] },
      screenshot: { id: 'screenshot', ico: '◉',   label: __ctx.tr('Screenshot'),           aliases: ['shot', 'screenshot'] },
    };
  
  
  
    __ctx.MENUS = {
      slash: [
        { title: __ctx.tr('Text & Überschriften'), ids: ['p', 'h1', 'h2', 'h3'] },
        { title: __ctx.tr('Aufzählungen'),         ids: ['ul', 'ol', 'check'] },
        { title: __ctx.tr('Code & Zitat'),         ids: ['code', 'quote', 'calloutInfo', 'calloutWarn', 'calloutDecision'] },
        { title: __ctx.tr('Einfügen'),             ids: ['link-internal', 'link', 'image', 'table', 'math', 'mathblock', 'hr', 'screenshot'] },
      ],
      text: [{ title: '', ids: ['p', 'h1', 'h2', 'h3'] }],
      paragraph: [{ title: '', ids: ['align-left', 'align-center', 'align-right', 'align-justify', 'indent-more', 'indent-less'] }],
      list: [{ title: '', ids: ['ul', 'ol', 'check'] }],
      codeblock: [{ title: '', ids: ['code', 'quote', 'calloutInfo', 'calloutWarn', 'calloutDecision'] }],
      insert: [{ title: '', ids: ['link-internal', 'link', 'image', 'table', 'math', 'mathblock', 'hr', 'screenshot'] }],
    };
  
  
  
    __ctx.BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, blockquote, pre, li, div';
  
  
    __ctx.ensureCaret = () => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && __ctx.selValid(sel.getRangeAt(0))) return;
      // Put the caret inside the last editable block instead of at the editor
      // root, so toolbar commands (quote/callout) act on that block.
      let target = __ctx.ed.lastElementChild;
      if (target && (target.tagName === 'UL' || target.tagName === 'OL')) target = target.lastElementChild;
      if (target && target.tagName === 'TABLE') {
        const cells = target.querySelectorAll('td, th');
        target = cells[cells.length - 1] || null;
      }
      if (target && target !== __ctx.ed && !['HR', 'IMG'].includes(target.tagName)) __ctx.placeCaretAtEnd(target);
      else __ctx.placeCaretAtEnd(__ctx.ed);
    };
  
  
    __ctx.escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  
  
  
    /* ---------- Paste bar (rich / structure / plain text) ---------- */
    __ctx.pasteState = null;
  
  
    // ---- Table picker (NxM) ----
    __ctx.PICKER_MAX = 10;
  
  
    if (__ctx.tablePickerEl) __ctx.tablePickerEl.addEventListener('mousedown', (e) => { if (e.target.closest('.table-picker-cell')) return; e.preventDefault(); });
  
  
  
    __ctx.tableContext = null;
  
  
    /* ---------- Code block language bar ---------- */
    __ctx.codeContext = null;
  
  
  
    /* ---------- Math popover & typed shortcuts ---------- */
    __ctx.mathPopAbort = null;
  
  
    __ctx.mathPopTarget = null;
  
  
  
    __ctx.shotBusy = false;
  
  
  
    /* ---------- Menu (toolbar + slash) ---------- */
    __ctx.menuState = null;
  
  
  
    /* ---------- Wiring: toolbar, menus, bubble, paste bar, keyboard ---------- */
    __ctx.menuButtons = [...__ctx.toolbarEl.querySelectorAll('.tb-btn[data-menu]')];
  
  
    for (const btn of __ctx.menuButtons) {
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', () => {
        if (__ctx.readOnly) return;
        const mode = btn.dataset.menu;
        if (__ctx.menuState && __ctx.menuState.mode === mode) { __ctx.closeMenu(); return; }
        __ctx.closeMenu();
        __ctx.ensureCaret();
        __ctx.restoreSel();
        btn.classList.add('open');
        btn.setAttribute('aria-expanded', 'true');
        __ctx.openMenu(mode, btn.getBoundingClientRect(), '');
      });
    }
  
  
  
    __ctx.menuEl.addEventListener('mousedown', (e) => e.preventDefault());
  
  
    __ctx.menuEl.addEventListener('click', (e) => {
      const row = e.target.closest('.menu-item');
      if (!row || !row.dataset.cmd) return;
      __ctx.executeMenu(__ctx.CMD[row.dataset.cmd]);
    });
  
  
  
    __ctx.bubbleEl.addEventListener('mousedown', (e) => e.preventDefault());
  
  
  
    __ctx.bubbleEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-cmd]');
      if (!btn) return;
      const cmd = btn.dataset.cmd;
      __ctx.ed.focus();
      __ctx.restoreSel();
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      if (cmd === 'clear') { __ctx.clearFormatting(); return; }
      if (sel.isCollapsed) return;
      __ctx.ensureHistoryBase();
      if (cmd === 'code') {
        __ctx.toggleInlineCode();
      } else if (cmd === 'superscript' || cmd === 'subscript') {
        __ctx.toggleInlineMark(cmd === 'superscript' ? 'sup' : 'sub');
      } else if (cmd === 'link') {
        const node = sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
        const existing = node && node.closest ? node.closest('a') : null;
        if (existing && __ctx.ed.contains(existing)) {
          __ctx.unwrapElement(existing);
        } else {
          __ctx.saveSel();
          const txt = __ctx.selectedText();
          if (__ctx.looksLikeUrl(txt)) { __ctx.applyLinkUrl(txt); }
          else { __ctx.openLinkBar(''); }
          return;
        }
      } else {
        document.execCommand(cmd, false, null);
      }
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
      __ctx.updateBubble();
      __ctx.updateBlockLabel();
    });
  
  
  
    __ctx.pasteBarEl.addEventListener('mousedown', (e) => e.preventDefault());
  
  
    __ctx.pasteBarEl.addEventListener('click', (e) => {
      if (e.target.closest('[data-paste-close]')) { __ctx.dismissPaste(); return; }
      const btn = e.target.closest('button[data-paste]');
      if (btn) {
        __ctx.ensureHistoryBase();
        __ctx.applyPasteMode(btn.dataset.paste);
      }
    });
  
  
  
    __ctx.tableBarEl.addEventListener('mousedown', (e) => e.preventDefault());
  
  
    __ctx.closeBgMenu = () => {
      const menu = __ctx.tableBarEl.querySelector('.table-bg-menu');
      const btn = __ctx.tableBarEl.querySelector('.table-bg-btn');
      if (menu) menu.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
      __ctx.tableBarEl.style.overflow = '';
    };
  
}
