'use strict';

/** Creates the editor DOM, refs, and initial content state. */
export function initializeEditorSurface(__ctx) {

    __ctx.wrap.classList.add('rich-editor-root');


    __ctx.chevron = `<svg class="chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;


    __ctx.wrap.innerHTML = `
      <div class="toolbar editor-toolbar" role="toolbar" aria-label="${__ctx.tr('Formatierung')}">
        <button type="button" class="tb-btn" data-menu="text" title="${__ctx.tr('Text & Überschriften')}" aria-haspopup="menu" aria-expanded="false"><span class="tb-label">${__ctx.tr('Text')}</span>${__ctx.chevron}</button>
        <button type="button" class="tb-btn" data-menu="paragraph" title="${__ctx.tr('Absatzausrichtung und Einzug')}" aria-haspopup="menu" aria-expanded="false"><span class="tb-label">${__ctx.tr('Absatz')}</span>${__ctx.chevron}</button>
        <button type="button" class="tb-btn" data-menu="list" title="${__ctx.tr('Aufzählungen')}" aria-haspopup="menu" aria-expanded="false"><span class="tb-label">${__ctx.tr('Aufzählung')}</span>${__ctx.chevron}</button>
        <button type="button" class="tb-btn" data-menu="codeblock" title="${__ctx.tr('Code & Zitat')}" aria-haspopup="menu" aria-expanded="false"><span class="tb-label">${__ctx.tr('Code / Zitat')}</span>${__ctx.chevron}</button>
        <button type="button" class="tb-btn" data-menu="insert" title="${__ctx.tr('Einfügen')}" aria-haspopup="menu" aria-expanded="false"><span class="tb-label">${__ctx.tr('Einfügen')}</span>${__ctx.chevron}</button>
        <span class="tb-spacer"></span>
        <span class="editor-history-controls" role="group" aria-label="${__ctx.tr('Bearbeitung')}">
          <button type="button" class="editor-history-btn" data-editor-history="undo" aria-label="${__ctx.tr('Rückgängig')}" title="${__ctx.tr('Rückgängig')} (Ctrl/Cmd+Z)" disabled>${__ctx.iconSvg('undo-2')}</button>
          <button type="button" class="editor-history-btn" data-editor-history="redo" aria-label="${__ctx.tr('Wiederholen')}" title="${__ctx.tr('Wiederholen')} (Ctrl/Cmd+Shift+Z)" disabled>${__ctx.iconSvg('redo-2')}</button>
        </span>
      </div>
      <div class="editor" contenteditable="true"></div>
      <div class="editor-menu" role="menu" hidden popover="manual"></div>
      <div class="editor-bubble" role="toolbar" aria-label="${__ctx.tr('Formatierung')}" hidden>
        <button type="button" data-cmd="bold" title="${__ctx.tr('Fett (Strg+B)')}"><b>B</b></button>
        <button type="button" data-cmd="italic" title="${__ctx.tr('Kursiv (Strg+I)')}"><i>I</i></button>
        <button type="button" data-cmd="underline" title="${__ctx.tr('Unterstrichen (Strg+U)')}"><u>U</u></button>
        <button type="button" data-cmd="strikeThrough" title="${__ctx.tr('Durchgestrichen')}"><s>S</s></button>
        <button type="button" data-cmd="superscript" aria-label="${__ctx.tr('Hochgestellt')}" title="${__ctx.tr('Hochgestellt')}">${__ctx.iconSvg('superscript')}</button>
        <button type="button" data-cmd="subscript" aria-label="${__ctx.tr('Tiefgestellt')}" title="${__ctx.tr('Tiefgestellt')}">${__ctx.iconSvg('subscript')}</button>
        <span class="text-color-wrap highlight-wrap">
          <button type="button" class="highlight-trigger" data-highlight-trigger aria-label="${__ctx.tr('Texthervorhebung')}" title="${__ctx.tr('Texthervorhebung')}" aria-expanded="false">${__ctx.iconSvg('paintbrush')}</button>
          <span class="text-color-menu highlight-menu" role="group" aria-label="${__ctx.tr('Texthervorhebung')}" hidden>${__ctx.highlightPaletteHtml()}</span>
        </span>
        <button type="button" data-cmd="code" class="mono" title="${__ctx.tr('Inline-Code')}">&lt;/&gt;</button>
        <button type="button" data-cmd="link" class="linkbtn" title="${__ctx.tr('Link')}">${__ctx.iconSvg('link')}</button>
        <span class="text-color-wrap">
          <button type="button" class="text-color-trigger" data-text-color-trigger aria-label="${__ctx.tr('Textfarbe')}" title="${__ctx.tr('Textfarbe')}" aria-expanded="false">${__ctx.iconSvg('palette', 'text-color-icon')}</button>
          <span class="text-color-menu" role="group" aria-label="${__ctx.tr('Textfarbe')}" hidden>${__ctx.textColorPaletteHtml()}</span>
        </span>
        <span class="sep"></span>
        <button type="button" data-cmd="clear" class="clearbtn" title="${__ctx.tr('Formatierung löschen (Strg+Leertaste)')}">
          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3.2h7M6.5 3.2v7.2M4.8 10.4h3.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M10.6 9.4l3.2 3.2M13.8 9.4l-3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="paste-bar" hidden>
        <span class="paste-label">${__ctx.tr('Einfügen')}</span>
        <button type="button" data-paste="rich" title="${__ctx.tr('Formatierung, Farben und Schriftgrößen übernehmen (Hintergründe werden entfernt)')}">${__ctx.tr('Mit Formatierung')}</button>
        <button type="button" data-paste="structure" title="${__ctx.tr('Fett, Kursiv, Links und Struktur behalten, Farben und Größen entfernen')}">${__ctx.tr('Ohne Farben')}</button>
        <button type="button" data-paste="text" title="${__ctx.tr('Nur der reine Text')}">${__ctx.tr('Nur Text')}</button>
        <button type="button" class="paste-close" data-paste-close title="${__ctx.tr('Schließen')}" aria-label="${__ctx.tr('Schließen')}">×</button>
      </div>
      <div class="table-bar" hidden>
        <span class="table-label">${__ctx.tr('Tabelle')}</span>
        <button type="button" data-table-action="row-add" title="${__ctx.tr('Zeile hinzufügen')}">${__ctx.tr('Zeile hinzufügen')}</button>
        <button type="button" data-table-action="col-add" title="${__ctx.tr('Spalte hinzufügen')}">${__ctx.tr('Spalte hinzufügen')}</button>
        <button type="button" data-table-action="row-del" title="${__ctx.tr('Zeile löschen')}">${__ctx.tr('Zeile löschen')}</button>
        <button type="button" data-table-action="col-del" title="${__ctx.tr('Spalte löschen')}">${__ctx.tr('Spalte löschen')}</button>
        <span class="table-bar-sep"></span>
        <span class="table-align-group" role="group" aria-label="${__ctx.tr('Textausrichtung in Tabelle')}">
          <button type="button" data-table-action="cell-align-left" aria-label="${__ctx.tr('Links ausrichten')}" title="${__ctx.tr('Links ausrichten')}">⇤</button>
          <button type="button" data-table-action="cell-align-center" aria-label="${__ctx.tr('Zentriert ausrichten')}" title="${__ctx.tr('Zentriert ausrichten')}">↔</button>
          <button type="button" data-table-action="cell-align-right" aria-label="${__ctx.tr('Rechts ausrichten')}" title="${__ctx.tr('Rechts ausrichten')}">⇥</button>
        </span>
        <span class="table-bar-sep"></span>
        <span class="table-bg-wrap">
          <button type="button" class="table-bg-btn" data-table-action="bg-menu" aria-haspopup="true" aria-expanded="false" title="${__ctx.tr('Hintergrundfarbe')}">${__ctx.tr('Hintergrund')} ▾</button>
          <div class="table-bg-menu" hidden>
            <button type="button" class="table-bg-opt table-bg-none" data-table-bg="" aria-label="${__ctx.tr('Keine Farbe')}">${__ctx.tr('Keine Farbe')}</button>
            <div class="table-bg-grid">${__ctx.tableBgPaletteHtml()}</div>
          </div>
        </span>
        <span class="table-bar-sep"></span>
        <button type="button" data-table-action="table-del" title="${__ctx.tr('Tabelle löschen')}" class="danger">${__ctx.tr('Tabelle löschen')}</button>
      </div>
      <div class="code-bar" hidden>
        <span class="code-label">${__ctx.tr('Sprache')}</span>
        <button type="button" class="code-lang-btn" aria-haspopup="menu" aria-expanded="false" title="${__ctx.tr('Sprache des Code-Blocks')}">
          <span class="code-lang-value">${__ctx.tr('Klartext')}</span>${__ctx.chevron}
        </button>
        <button type="button" class="code-exit-btn" aria-label="${__ctx.tr('Text darunter')}" title="${__ctx.tr('Codeblock verlassen (Strg/Cmd+Enter)')}">↵ ${__ctx.tr('Text darunter')}</button>
        <div class="code-lang-menu" role="menu" hidden></div>
      </div>
      <div class="table-picker" hidden>
        <div class="table-picker-label">0 × 0</div>
        <div class="table-picker-grid"></div>
      </div>
      <input type="file" accept="image/*" style="display:none" />
    `;


    __ctx.ed = __ctx.wrap.querySelector('.editor');


    __ctx.toolbarEl = __ctx.wrap.querySelector('.toolbar');


    __ctx.undoButton = __ctx.toolbarEl.querySelector('[data-editor-history="undo"]');
    __ctx.redoButton = __ctx.toolbarEl.querySelector('[data-editor-history="redo"]');


    __ctx.menuEl = __ctx.wrap.querySelector('.editor-menu');


    __ctx.initTextColor();
    __ctx.initHighlight();


    __ctx.bubbleEl = __ctx.wrap.querySelector('.editor-bubble');


    __ctx.pasteBarEl = __ctx.wrap.querySelector('.paste-bar');


    __ctx.tableBarEl = __ctx.wrap.querySelector('.table-bar');


    __ctx.codeBarEl = __ctx.wrap.querySelector('.code-bar');


    __ctx.codeLangMenuEl = __ctx.wrap.querySelector('.code-lang-menu');


    __ctx.tablePickerEl = __ctx.wrap.querySelector('.table-picker');


    __ctx.ensurePositioned = () => {
      if (getComputedStyle(__ctx.wrap).position === 'static') __ctx.wrap.style.position = 'relative';
    };


    __ctx.EMPTY_HTML = '<p><br></p>';


    __ctx.canonicalHtml = () => {
      const clone = __ctx.ed.cloneNode(true);
      __ctx.canonicalizeMath(clone);
      clone.querySelectorAll('.mermaid-preview, [data-mermaid-pad]').forEach((el) => el.remove());
      clone.querySelectorAll('pre').forEach((el) => {
        el.classList.remove('mermaid-source-collapsed', 'mermaid-source-open');
        el.removeAttribute('contenteditable');
        if (!el.classList.length) el.removeAttribute('class');
      });
      clone.querySelectorAll('img.image-loading, img.image-failed').forEach((img) => {
        img.classList.remove('image-loading', 'image-failed');
        img.removeAttribute('aria-busy');
      });
      return clone.innerHTML;
    };


    __ctx.currentHtml = () => {
      const html = __ctx.canonicalHtml();
      return /^(?:<p><br\s*\/?>|<p><\/p>|<br\s*\/?>)$/i.test(html.trim()) ? '' : html;
    };


    __ctx.ed.innerHTML = __ctx.getHtml() || __ctx.EMPTY_HTML;


    const trackedImages = new WeakSet();
    const finishedImages = new WeakSet();
    const finishImage = (image, failed) => {
      finishedImages.add(image);
      image.classList.remove('image-loading');
      image.classList.toggle('image-failed', failed);
      image.removeAttribute('aria-busy');
    };
    const trackImage = (image) => {
      if (trackedImages.has(image) || finishedImages.has(image)) return;
      trackedImages.add(image);
      if (image.complete) {
        if (!image.naturalWidth) finishImage(image, true);
        return;
      }
      image.classList.add('image-loading');
      image.setAttribute('aria-busy', 'true');
    };
    const trackImages = (root) => {
      if (root instanceof HTMLImageElement) trackImage(root);
      root.querySelectorAll?.('img').forEach(trackImage);
    };
    trackImages(__ctx.ed);
    __ctx.ed.addEventListener('load', (event) => {
      if (event.target instanceof HTMLImageElement) finishImage(event.target, false);
    }, true);
    __ctx.ed.addEventListener('error', (event) => {
      if (event.target instanceof HTMLImageElement) finishImage(event.target, true);
    }, true);
    new MutationObserver((records) => {
      records.forEach((record) => record.addedNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) trackImages(node);
      }));
    }).observe(__ctx.ed, { childList: true, subtree: true });


    __ctx.hydrateMath(__ctx.ed);


    __ctx.applyAllTableSizing();


    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch {}


    // Keep a width attribute as a fallback for browsers that drop inline styles
    // when an image is moved inside the contenteditable.
    __ctx.applyWidthFallback = () => {
      for (const img of __ctx.ed.querySelectorAll('img')) {
        const w = img.style.width;
        if (/^\d+px$/.test(w)) img.setAttribute('width', String(parseInt(w, 10)));
      }
    };


    __ctx.applyWidthFallback();
    __ctx.highlightCodeBlocks(__ctx.ed);
    __ctx.renderMermaidBlocks(__ctx.ed);


    __ctx.applyReadOnlyState = () => {
      __ctx.ed.contentEditable = String(!__ctx.readOnly);
      __ctx.setMermaidSourceEditing?.(__ctx.ed, !__ctx.readOnly);
      if (__ctx.toolbarEl) {
        __ctx.toolbarEl.hidden = __ctx.readOnly && !__ctx.keepToolbarReadOnly;
        __ctx.toolbarEl.querySelectorAll('.tb-btn').forEach((button) => {
          button.hidden = __ctx.readOnly && __ctx.keepToolbarReadOnly;
          button.disabled = __ctx.readOnly;
        });
        const history = __ctx.toolbarEl.querySelector('.editor-history-controls');
        if (history) history.hidden = __ctx.readOnly && __ctx.keepToolbarReadOnly;
      }
      const file = __ctx.wrap.querySelector('input[type=file]');
      if (file) file.hidden = __ctx.readOnly;
      __ctx.updateHistoryControls?.();
    };
    __ctx.applyReadOnlyState();
}
