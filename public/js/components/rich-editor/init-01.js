'use strict';

/**
 * Rich editor module: editor initialization statements
 */

export function runInit01(__ctx) {
  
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
      return clone.innerHTML;
    };
  
  
    __ctx.currentHtml = () => {
      const html = __ctx.canonicalHtml();
      return /^(?:<p><br\s*\/?>|<p><\/p>|<br\s*\/?>)$/i.test(html.trim()) ? '' : html;
    };
  
  
    __ctx.ed.innerHTML = __ctx.getHtml() || __ctx.EMPTY_HTML;
  
  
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
  
  
    if (__ctx.readOnly) {
      __ctx.ed.contentEditable = 'false';
      if (__ctx.toolbarEl) __ctx.toolbarEl.hidden = true;
      const file = __ctx.wrap.querySelector('input[type=file]');
      if (file) file.hidden = true;
    }
  
  
  
    // Image size: click an image -> selection frame + handle in the bottom right, drag dynamically;
    // Frame/handle are floating overlays (they do not pollute the note HTML); width (px) stays in the HTML.
    // Pixel width keeps the image stable when the editor changes width (notes maximize/minimize).
    __ctx.imgHandle = null;
  __ctx.imgFrame = null;
  __ctx.imgCur = null;
  __ctx.imgDrag = null;
  __ctx.imgLayer = null;
  
  
    __ctx.moveCandidate = null;
  __ctx.moveGhost = null;
  
   // custom image move (no native image drag)
    __ctx.clipboardImage = null;
  
   // width/dimensions of the image copied with Ctrl+C/X
    __ctx.hideImgHandle = () => {
      if (__ctx.imgLayer) { __ctx.imgLayer.remove(); __ctx.imgLayer = null; }
      __ctx.imgHandle = null;
      __ctx.imgFrame = null;
      __ctx.imgCur = null;
    };
  
  
    __ctx.positionImgHandle = () => {
      if (!__ctx.imgHandle || !__ctx.imgLayer || !__ctx.imgCur || !__ctx.imgCur.isConnected) return;
      // The layer covers only the visible editor viewport. Clipping the frame and
      // handle here keeps them inside the input area even for oversized images.
      const er = __ctx.ed.getBoundingClientRect(), wr = __ctx.wrap.getBoundingClientRect();
      __ctx.imgLayer.style.left = (er.left - wr.left) + 'px';
      __ctx.imgLayer.style.top = (er.top - wr.top) + 'px';
      __ctx.imgLayer.style.width = er.width + 'px';
      __ctx.imgLayer.style.height = er.height + 'px';
      const lr = __ctx.imgLayer.getBoundingClientRect(), ir = __ctx.imgCur.getBoundingClientRect();
      // Keep the handle fully inside the visible editor area (the layer clips
      // the frame, but the handle must stay reachable).
      const hs = 14;
      const hx = Math.max(0, Math.min(er.width - hs, ir.right - lr.left - hs - 2));
      const hy = Math.max(0, Math.min(er.height - hs, ir.bottom - lr.top - hs - 2));
      __ctx.imgHandle.style.left = hx + 'px';
      __ctx.imgHandle.style.top = hy + 'px';
      __ctx.imgFrame.style.left = (ir.left - lr.left - 3) + 'px';
      __ctx.imgFrame.style.top = (ir.top - lr.top - 3) + 'px';
      __ctx.imgFrame.style.width = (ir.width + 4) + 'px';
      __ctx.imgFrame.style.height = (ir.height + 4) + 'px';
    };
  
  
    __ctx.selectImg = (img) => {
      if (getComputedStyle(__ctx.wrap).position === 'static') __ctx.wrap.style.position = 'relative';
      __ctx.imgCur = img;
      if (!__ctx.imgHandle) {
        __ctx.imgLayer = document.createElement('div');
        __ctx.imgLayer.className = 'img-frame-layer';
        __ctx.wrap.appendChild(__ctx.imgLayer);
        __ctx.imgFrame = document.createElement('div');
        __ctx.imgFrame.className = 'img-frame';
        __ctx.imgLayer.appendChild(__ctx.imgFrame);
        __ctx.imgHandle = document.createElement('div');
        __ctx.imgHandle.className = 'img-handle';
        __ctx.imgHandle.title = __ctx.tr('Ziehen zum Ändern der Bildgröße');
        __ctx.imgHandle.addEventListener('mousedown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!__ctx.imgCur || !__ctx.imgCur.isConnected) return;
          __ctx.ensureHistoryBase();
          const ir = __ctx.imgCur.getBoundingClientRect();
          __ctx.imgDrag = { startX: e.clientX, startW: ir.width, maxW: __ctx.ed.getBoundingClientRect().width };
          document.body.style.cursor = 'nwse-resize';
        });
        __ctx.imgLayer.appendChild(__ctx.imgHandle);
      }
      __ctx.positionImgHandle();
    };
  
}
