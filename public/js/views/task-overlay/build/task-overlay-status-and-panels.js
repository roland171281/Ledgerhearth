'use strict';

/**
 * Install completion/wait controls, tags, and auxiliary task overlay panels.
 */

import { createBacklinksPanel } from '../../../components/backlinks-panel.js';
import { installOverlaySectionTabs } from '../../../components/overlay-section-tabs.js';

/**
 * Install completion, wait, tag, and panel controls on a task overlay.
 * @param {object} __ctx Per-overlay factory context and shared services.
 * @param {object} __lc State for the overlay currently being built.
 * @returns {void}
 */
export function installTaskOverlayStatusAndPanels(__ctx, __lc) {
  
      __lc.wheelStep(__lc.due, (dir) => {
        // Empty = nothing set: the first wheel movement defaults to today,
        // then ±1 day per step
        if (!__lc.due.value) { __lc.setDue(__ctx.localDateStr(new Date())); return; }
        const base = new Date(__lc.due.value + 'T12:00:00');
        base.setDate(base.getDate() + dir);
        __lc.setDue(__ctx.localDateStr(base));
      });
  
  
    
      __ctx.tagEditor(__lc.fieldsEl.querySelector('#f-tags-editor'), __lc.t);
  
  
    
      // Done in the top right: large check + completion timestamp (backdatable)
      __lc.donePill = __lc.root.querySelector('#f-done-pill');
  
  
      __lc.doneDate = __lc.root.querySelector('#f-done-date');
  
  
      __lc.syncDone = () => {
        __lc.donePill.classList.toggle('on', !!__lc.t.done);
        __lc.doneDate.style.display = __lc.t.done ? '' : 'none';
        if (__lc.t.completedAt) __lc.doneDate.value = __lc.t.completedAt.slice(0, 10);
      };
  
  
      __lc.syncDone();
  
  
      __lc.doneDate.addEventListener('click', (e) => e.stopPropagation());
  
   // Datum-Klick = kein Toggle
    
      // "Waiting for" button in the header: click -> text input -> task to WAITING (empty + Enter = back)
      __lc.waitControl = __lc.root.querySelector('#f-wait-control');
  
  
      __lc.waitBtn = __lc.root.querySelector('#f-wait-btn');
  
  
      __lc.waitClear = __lc.root.querySelector('#f-wait-clear');
  
  
      __lc.waitInput = __lc.root.querySelector('#f-wait-input');
  
  
      __lc.syncWait = () => {
        __lc.waitBtn.innerHTML = `${__ctx.iconSvg('hourglass', 'icon-waiting button-icon')}<span class="wb-label"></span>`;
        __lc.waitBtn.querySelector('.wb-label').textContent = __lc.t.waitingFor
          ? __ctx.tr('Wartet auf: {name}', { name: __lc.t.waitingFor })
          : __ctx.tr('Wartet auf');
        const active = !!__lc.t.waitingFor || __lc.t.list === 'waiting';
        __lc.waitBtn.classList.toggle('on', active);
        __lc.waitControl.classList.toggle('on', active);
        __lc.waitClear.hidden = !active;
      };
  
  
      __lc.syncWait();
  
  
      __lc.waitBtn.onclick = () => {
        __lc.waitControl.style.display = 'none';
        __lc.waitInput.style.display = '';
        __lc.waitInput.value = __lc.t.waitingFor || '';
        __lc.waitInput.focus();
        __lc.waitInput.select();
      };
  
  
      __lc.waitClear.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        __lc.t.waitingFor = '';
        if (__lc.t.list === 'waiting') {
          __lc.t.list = __lc.t.prevList || 'backlog';
          __lc.t.prevList = undefined;
        }
        __ctx.patchTaskRemote(__lc.t.id, { waitingFor: '', list: __lc.t.list, prevList: __lc.t.prevList || null });
        __lc.listSelect.update();
        __lc.syncWait();
        __ctx.render();
      };
  
  
      __lc.closeWaitInput = () => { __lc.waitInput.style.display = 'none'; __lc.waitControl.style.display = ''; __lc.syncWait(); };
  
  
      __lc.waitInput.onkeydown = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); __lc.closeWaitInput(); return; }
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const v = __lc.waitInput.value.trim();
        __lc.t.waitingFor = v;
        if (v) {
          if (__lc.t.list !== 'waiting') { __lc.t.prevList = __lc.t.list; __lc.t.list = 'waiting'; }
        } else if (__lc.t.list === 'waiting') {
          // Empty entry = waiting ended -> back to the previous list
          __lc.t.list = __lc.t.prevList || 'backlog';
          __lc.t.prevList = undefined;
        }
        __ctx.patchTaskRemote(__lc.t.id, { waitingFor: __lc.t.waitingFor, list: __lc.t.list, prevList: __lc.t.prevList || null });
        __lc.listSelect.update();
        __lc.closeWaitInput();
        __ctx.render();
      };
  
  
      __lc.waitInput.onblur = __lc.closeWaitInput;
  
  
      __lc.donePill.onclick = (e) => {
        if (e.target === __lc.doneDate) return;
        if (__lc.t.done) __ctx.reopenTask(__lc.t); else __ctx.completeTask(__lc.t);
        __lc.syncDone();
        __ctx.render();
      };
  
  
      __lc.doneDate.onchange = () => {
        if (!__lc.doneDate.value || !__lc.t.done) return;
        const oldTime = (__lc.t.completedAt || '').includes('T') ? __lc.t.completedAt.split('T')[1] : new Date().toTimeString().slice(0, 8);
        __lc.t.completedAt = __lc.doneDate.value + 'T' + oldTime;
        __ctx.patchTaskRemote(__lc.t.id, { completedAt: __lc.t.completedAt });
        __ctx.render();
      };
  
  
    
      // Comments - outside the scrollable content, always visible
      __ctx.buildComments(__lc.root.querySelector('#ov-comments'), __lc.t);
  
  
    
      // Trac history - collapsed by default, loads when expanded
      __ctx.buildHistory(__lc.root.querySelector('#ov-history'), __lc.t);

      __lc.backlinks = createBacklinksPanel({
        host: __lc.root.querySelector('#ov-backlinks'),
        getTarget: () => __lc.t._draft ? null : ({ type: 'task', id: __lc.t.id }),
      });
      installOverlaySectionTabs(__lc.root.querySelector('.overlay-sections'));
  
  
    
      __lc.card = __lc.root.querySelector('.overlay-card');
  
  
      __ctx.overlayDom = {
        root: __lc.root, card: __lc.card,
        titleEl: __lc.titleEl,
        railEl: __lc.root.querySelector('#ov-rail'),
        contentEl: __lc.root.querySelector('#ov-content'),
        builtFor: __lc.t.id,
        shownSub: undefined,
        syncDone: __lc.syncDone,
        syncWait: __lc.syncWait,
        syncDue: __lc.updateDueState,
        dueEl: __lc.due,
        listSelect: __lc.listSelect,
        prioSelect: __lc.prioSelect,
        projectSelect: __lc.projectSelect,
        ownerSelect: __lc.ownerSelect,
        ownerField: __lc.ownerField,
        backlinks: __lc.backlinks,
      };
  
  
    
      if (__ctx.overlay && __ctx.overlay.isNew) __lc.titleEl.focus();
  
}
