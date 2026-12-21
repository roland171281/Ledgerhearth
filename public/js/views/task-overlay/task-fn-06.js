'use strict';

/**
 * Factory module createTaskOverlay: functions (task-fn-06).
 */

export function installTaskFn06(__ctx) {
  
  
  async function openTrashModal() {
    document.querySelector('.trash-backdrop')?.remove();
    const bd = document.createElement('div');
    bd.className = 'confirm-backdrop trash-backdrop';
    bd.innerHTML = `
      <div class="account-box">
        <div class="account-head">
          <h3>${__ctx.iconSvg('trash-2', 'icon-danger section-icon')}${__ctx.tr('Papierkorb (gelöschte Aufgaben)')}</h3>
          <button class="acc-close" title="${__ctx.tr('Schließen')}">✕</button>
        </div>
        <div id="trash-list" class="tok-list">${__ctx.tr('Lade …')}</div>
      </div>
    `;
    document.body.appendChild(bd);
    const close = () => bd.remove();
    bd.querySelector('.acc-close').onclick = close;
    bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });
  
    const listEl = bd.querySelector('#trash-list');
    try {
      const { deleted } = await __ctx.api.listTrash();
      if (!deleted.length) {
        listEl.innerHTML = `<div class="c-empty">${__ctx.tr('Papierkorb ist leer')}</div>`;
        return;
      }
      listEl.innerHTML = '';
      for (const item of deleted) {
        const row = document.createElement('div');
        row.className = 'tok-row';
        const info = document.createElement('span');
        info.className = 'tok-info';
        info.textContent = __ctx.tr('{title} · gelöscht {time} ({actor})', {
          title: (item.snapshot && item.snapshot.title) || __ctx.tr('(ohne Titel)'),
          time: __ctx.fmtTime(item.deletedAt),
          actor: item.actor,
        });
        const btn = document.createElement('button');
        btn.className = 'acc-btn';
        btn.textContent = __ctx.tr('Wiederherstellen');
        btn.onclick = async () => {
          await __ctx.api.restoreTask(item.taskId, item.rev);
          await __ctx.loadAllData();
          close();
          __ctx.render();
        };
        row.append(info, btn);
        listEl.appendChild(row);
      }
    } catch (err) {
      listEl.textContent = __ctx.i18n.errorMessage(err);
    }
  }
  
  
  
  
  
    function getOverlay() { return __ctx.overlay; }
  
  
    function setOverlay(next) { __ctx.overlay = next; }
  
  
    function addSubtaskToCurrent() {
      if (!__ctx.overlay) return false;
      const t = __ctx.getTask(__ctx.overlay.id);
      if (!t) return false;
      __ctx.addSubtask(t);
      return true;
    }

  return { openTrashModal, getOverlay, setOverlay, addSubtaskToCurrent };
}
