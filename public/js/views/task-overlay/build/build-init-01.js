'use strict';

/**
 * buildOverlay nested init statements (build-init-01).
 */

/** Runs extracted nested initialization statements. */
export function runBuildInit01(__ctx, __lc) {
  
      __lc.root = document.createElement('div');
  
  
      __lc.root.id = 'overlay-root';
  
  
      __lc.root.className = 'overlay-backdrop' + (__lc.t.capabilities?.edit ? '' : ' task-read-only');
  
  
      __lc.root.innerHTML = `
        <div class="overlay-card" data-testid="task-overlay">
          <div class="overlay-head">
            <div class="done-pill" id="f-done-pill" title="${__ctx.tr('Aufgabe erledigen / wiedereröffnen')}">
              <span class="pill-check">✓</span><span class="pill-label">${__ctx.tr('Erledigt')}</span>
              <input type="date" id="f-done-date" class="pill-date" title="${__ctx.tr('Erledigt am (änderbar, zählt fürs Tagebuch)')}" />
            </div>
            <span class="wait-control" id="f-wait-control">
              <button class="ghost-btn wait-btn" id="f-wait-btn" title="${__ctx.tr('Wartet auf jemanden – setzt die Aufgabe nach WAITING')}"></button>
              <button type="button" class="wait-clear" id="f-wait-clear" title="${__ctx.tr('Wartet-auf-Eintrag entfernen')}" hidden>✕</button>
            </span>
            <input type="text" class="wait-input" id="f-wait-input" placeholder="${__ctx.tr('Wer wartet? (Enter)')}" style="display:none" />
            <span class="spacer"></span>
            <button class="danger-btn" id="ov-del" data-testid="overlay-delete">${__ctx.tr('Löschen')}</button>
            <button class="back-btn" id="ov-close" data-testid="overlay-close" title="${__ctx.tr('Schließen (Esc)')}">✕ ${__ctx.tr('Schließen')}</button>
          </div>
          <input id="detail-title" data-testid="overlay-title" placeholder="${__ctx.tr('Titel')}" />
          <div class="fields" id="ov-fields"></div>
          <div class="overlay-body">
            <div class="sub-rail" id="ov-rail" style="display:none"></div>
            <div class="overlay-content" id="ov-content"></div>
          </div>
          <div class="overlay-sections">
            <div class="comments-block overlay-comments collapsed" id="ov-comments"></div>
            <div class="comments-block overlay-history collapsed" id="ov-history"></div>
            <div class="comments-block overlay-comments overlay-backlinks collapsed" id="ov-backlinks"></div>
          </div>
        </div>
      `;
  
  
      __lc.root.addEventListener('mousedown', (e) => { if (e.target === __lc.root) __ctx.closeOverlay(); });
  
  
      document.body.appendChild(__lc.root);
  
  
    
      __lc.titleEl = __lc.root.querySelector('#detail-title');
  
  
      __lc.titleEl.value = __lc.t.title;
  
  
      __lc.titleEl.oninput = () => {
        __lc.t.title = __lc.titleEl.value;
        if (__lc.t._draft) {
          // The task is really created only once it has a title; before that it is local only
          if (__lc.t.title.trim()) __ctx.promoteDraft(__lc.t);
          return;
        }
        __ctx.queueMutation('task-title:' + __lc.t.id, (opts) => __ctx.patchTaskRemote(__lc.t.id, { title: __lc.t.title }, opts));
      };
  
  
      __lc.titleEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); __ctx.$('#ov-content .editor')?.focus(); } };
  
  
      __lc.titleEl.title = __ctx.tr('Klick: Hauptinhalt anzeigen');
  
  
      // Clicking the main title = back to the main content (when a subtask is currently open)
      __lc.titleEl.addEventListener('mousedown', (e) => {
        if (__ctx.overlay && __ctx.overlay.sub) {
          e.preventDefault();
          __ctx.overlay.sub = null;
          __ctx.render();
          __lc.titleEl.focus();
        }
      });
  
  
    
      __lc.root.querySelector('#ov-close').onclick = () => __ctx.closeOverlay();
  
  
      __lc.root.querySelector('#ov-del').onclick = () => {
        __ctx.askConfirm(__ctx.tr('Aufgabe wirklich löschen?'), () => {
          __ctx.getData().tasks = __ctx.getData().tasks.filter((x) => x.id !== __lc.t.id);
          __ctx.deleteTaskRemote(__lc.t.id);
          __ctx.overlay = null;
          __ctx.render();
        }, __ctx.tr('Löschen'));
      };
      __lc.root.querySelector('#ov-del').hidden = !__lc.t.capabilities?.delete;
  
  
    
      // Fields (integrated, full width below the title)
      __lc.fieldsEl = __lc.root.querySelector('#ov-fields');
  
  
      __lc.fieldsEl.innerHTML = `
        <button class="ghost-btn" id="ov-add-sub">${__ctx.tr('＋ Unteraufgabe')}</button>
        <div class="field field-pill select-field" id="f-list-field" title="${__ctx.tr('Mausrad: Liste wechseln')}">
          <span class="field-label">${__ctx.tr('Liste')}</span>
          <button type="button" class="field-select-trigger" id="f-list-trigger">
            <span class="field-select-value" id="f-list-value"></span>
            <span class="field-select-caret" aria-hidden="true">▾</span>
          </button>
          <div class="field-menu" id="f-list-menu" hidden></div>
        </div>
        <div class="field field-pill select-field" id="f-prio-field" title="${__ctx.tr('Mausrad: Priorität ändern')}">
          <span class="field-label">${__ctx.tr('Priorität')}</span>
          <button type="button" class="field-select-trigger" id="f-prio-trigger">
            <span class="field-select-value" id="f-prio-value"></span>
            <span class="field-select-caret" aria-hidden="true">▾</span>
          </button>
          <div class="field-menu" id="f-prio-menu" hidden></div>
        </div>
        <div class="field field-pill select-field" id="f-project-field">
          <span class="field-label">${__ctx.tr('Projekt')}</span>
          <button type="button" class="field-select-trigger" id="f-project-trigger">
            <span class="field-select-value" id="f-project-value"></span>
            <span class="field-select-caret" aria-hidden="true">▾</span>
          </button>
          <div class="field-menu" id="f-project-menu" hidden></div>
        </div>
        <div class="field field-pill select-field" id="f-owner-field" hidden>
          <span class="field-label">${__ctx.tr('Eigentümer')}</span>
          <button type="button" class="field-select-trigger" id="f-owner-trigger">
            <span class="field-select-value" id="f-owner-value"></span>
            <span class="field-select-caret" aria-hidden="true">▾</span>
          </button>
          <div class="field-menu" id="f-owner-menu" hidden></div>
        </div>
        <div class="field field-pill tags-field">
          <span class="field-label">${__ctx.tr('Tags')}</span>
          <div class="tag-editor" id="f-tags-editor"></div>
        </div>
        <div class="field field-pill due-field">
          <span class="field-label">${__ctx.tr('Fällig')}</span>
          <div class="due-editor">
            <button type="button" class="due-trigger" id="f-due-trigger" aria-haspopup="dialog" aria-expanded="false" aria-controls="f-due-popover">
              <span class="due-dot" aria-hidden="true"></span>
              <span class="due-trigger-label" id="f-due-label"></span>
              <span class="due-caret" aria-hidden="true">▾</span>
            </button>
            <div class="due-popover" id="f-due-popover" role="dialog" aria-label="${__ctx.tr('Fälligkeit')}" hidden>
              <label class="due-date-row" for="f-due">
                <span class="due-popover-label">${__ctx.tr('Fällig am')}</span>
                <input type="date" id="f-due" />
              </label>
              <div class="due-quick" id="f-due-quick">
                <button type="button" data-due-days="0">${__ctx.tr('Heute')}</button>
                <button type="button" data-due-days="1">${__ctx.tr('Morgen')}</button>
                <button type="button" data-due-days="7">${__ctx.tr('Nächste Woche')}</button>
                <button type="button" class="due-clear" id="f-due-clear" data-due-clear="1" title="${__ctx.tr('Fälligkeit entfernen')}" aria-label="${__ctx.tr('Fälligkeit entfernen')}" hidden>${__ctx.iconSvg('trash-2', 'icon-danger button-icon')}</button>
              </div>
            </div>
          </div>
        </div>
      `;
  
  
    
      __lc.fieldsEl.querySelector('#ov-add-sub').onclick = () => __ctx.addSubtask(__lc.t);
  
  
      __lc.listOptions = () => {
        const options = [
          { value: 'inbox', label: 'INBOX' },
          { value: 'working', label: 'WORKING ON' },
          { value: 'backlog', label: 'BACKLOG' },
          { value: 'waiting', label: 'WAITING' },
        ];
        if (__lc.t.list === 'done') options.push({ value: 'done', label: __ctx.tr('DONE (erledigt)') });
        return options;
      };
  
  
      __lc.setList = (value) => {
        const old = __lc.t.list;
        __lc.t.list = value;
        // WORKING and WAITING remember where the task came from so that clearing
        // the state can return it to the previous list.
        if (__lc.t.list === 'working' || __lc.t.list === 'waiting') {
          if (old !== __lc.t.list) __lc.t.prevList = old;
        } else {
          __lc.t.prevList = undefined;
        }
        if (__lc.t.list !== 'waiting' && __lc.t.waitingFor) __lc.t.waitingFor = '';
        __ctx.patchTaskRemote(__lc.t.id, { list: __lc.t.list, prevList: __lc.t.prevList || null, waitingFor: __lc.t.waitingFor });
        __ctx.render();
      };
  
  
      __lc.listSelect = __ctx.createFieldSelect({
        root: __lc.root,
        field: __lc.fieldsEl.querySelector('#f-list-field'),
        trigger: __lc.fieldsEl.querySelector('#f-list-trigger'),
        menu: __lc.fieldsEl.querySelector('#f-list-menu'),
        valueEl: __lc.fieldsEl.querySelector('#f-list-value'),
        options: __lc.listOptions,
        label: __ctx.tr('Liste'),
        getValue: () => __lc.t.list,
        onSelect: __lc.setList,
        isDisabled: () => __lc.t.list === 'done',
      });
  
  
      __lc.due = __lc.fieldsEl.querySelector('#f-due');
  
  
      __lc.dueTrigger = __lc.fieldsEl.querySelector('#f-due-trigger');
  
  
      __lc.dueTriggerLabel = __lc.fieldsEl.querySelector('#f-due-label');
  
  
      __lc.duePopover = __lc.fieldsEl.querySelector('#f-due-popover');
  
  
      __lc.dueClear = __lc.fieldsEl.querySelector('#f-due-clear');
  
}
