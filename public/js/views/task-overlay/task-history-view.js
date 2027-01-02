'use strict';

/**
 * Task history rendering and revision previews.
 */

export function installTaskHistoryView(__ctx) {
  
  
  function buildHistory(c, t) {
    c.innerHTML = `
      <h3 id="h-toggle" title="${__ctx.tr('Änderungshistorie ein-/ausklappen')}">${__ctx.iconSvg('history', 'icon-history section-icon')}${__ctx.tr('Verlauf')} <span class="kcount" id="h-count">…</span><span class="c-caret">▾</span></h3>
      <div class="c-body" id="h-body">
        <div class="h-list" id="h-list"><div class="c-empty">${__ctx.tr('Zum Laden aufklappen …')}</div></div>
      </div>
    `;
    let loaded = false;
    const refresh = async () => {
      const listEl = c.querySelector('#h-list');
      if (!listEl) return;
      listEl.innerHTML = `<div class="c-empty">${__ctx.tr('Lade Verlauf …')}</div>`;
      try {
        const { history } = await __ctx.api.getTaskHistory(t.id);
        loaded = true;
        const cntEl = c.querySelector('#h-count');
        if (cntEl) cntEl.textContent = String(history.length);
        listEl.innerHTML = '';
        if (!history.length) {
          listEl.innerHTML = `<div class="c-empty">${__ctx.tr('Noch keine Änderungen protokolliert')}</div>`;
          return;
        }
        for (const [index, entry] of history.entries()) {
          const displayRev = entry.displayRev ?? entry.rev;
          const item = document.createElement('div');
          item.className = 'h-item';
          const head = document.createElement('div');
          head.className = 'h-head';
          const meta = document.createElement('span');
          meta.className = 'h-meta';
          meta.textContent = `#${displayRev} · ${__ctx.fmtTime(entry.changedAt)} · ${entry.actor}`;
          const btns = document.createElement('span');
          btns.className = 'h-btns';
          const viewBtn = document.createElement('button');
          viewBtn.textContent = __ctx.tr('Ansehen');
          viewBtn.onclick = () => __ctx.openRevisionPreview(t, entry);
          btns.appendChild(viewBtn);
          if (t.capabilities?.restoreHistory && index > 0 && entry.action !== 'delete') {
            const restBtn = document.createElement('button');
            restBtn.textContent = __ctx.tr('Wiederherstellen');
            restBtn.onclick = () => {
              __ctx.askConfirm(__ctx.tr('Revision #{rev} vom {date} wiederherstellen?', { rev: displayRev, date: __ctx.fmtTime(entry.changedAt) }), async () => {
                await __ctx.api.restoreTask(t.id, entry.id);
                await __ctx.loadAllData();
                __ctx.render();
                if (!c.classList.contains('collapsed')) refresh();
              }, __ctx.tr('Wiederherstellen'));
            };
            btns.appendChild(restBtn);
          }
          head.append(meta, btns);
          item.appendChild(head);
  
          const changesBox = document.createElement('div');
          changesBox.className = 'h-changes';
          for (const [k, delta] of Object.entries(entry.changes || {})) {
            const row = document.createElement('div');
            row.className = 'h-change-row';
            const lbl = document.createElement('b');
            lbl.textContent = __ctx.tr(__ctx.HISTORY_FIELD_LABELS[k] || k) + ': ';
            row.appendChild(lbl);
            if (k === 'note') {
              row.appendChild(__ctx.buildTextDiffEl(delta.old, delta.new));
            } else if (k === 'created' || k === 'restored') {
              const sp = document.createElement('span');
              sp.textContent = String(delta.new || '');
              row.appendChild(sp);
            } else if (k === 'deleted') {
              const sp = document.createElement('span');
              sp.textContent = String(delta.old || '');
              row.appendChild(sp);
            } else {
              const sp = document.createElement('span');
              sp.textContent = `${__ctx.fmtFieldVal(k, delta.old)} → ${__ctx.fmtFieldVal(k, delta.new)}`;
              row.appendChild(sp);
            }
            changesBox.appendChild(row);
          }
          item.appendChild(changesBox);
          listEl.appendChild(item);
        }
      } catch (err) {
        listEl.innerHTML = `<div class="c-empty">${__ctx.tr('Fehler: {message}', { message: __ctx.i18n.errorMessage(err) })}</div>`;
      }
    };
    c.querySelector('#h-toggle').onclick = () => {
      const collapsed = c.classList.toggle('collapsed');
      if (!collapsed && !loaded) refresh();
    };
    c._refreshHistory = refresh;
    refresh();
  }
  
  
  
  function openRevisionPreview(t, entry) {
    const returnFocus = document.activeElement;
    document.querySelector('.rev-preview-backdrop')?.remove();
    const s = entry.snapshot || {};
    const displayRev = entry.displayRev ?? entry.rev;
    const bd = document.createElement('div');
    bd.className = 'confirm-backdrop rev-preview-backdrop';
    bd.innerHTML = `
      <div class="rev-preview-box">
        <div class="rev-banner">
          <span>${__ctx.iconSvg('clock', 'icon-accent button-icon')}${__ctx.tr('Vorschau Revision #{rev} · {time} ({actor})', { rev: displayRev, time: __ctx.fmtTime(entry.changedAt), actor: entry.actor })}</span>
          <span class="spacer"></span>
          <button id="rev-restore">${__ctx.tr('Diesen Stand wiederherstellen')}</button>
          <button id="rev-close">${__ctx.tr('Schließen')}</button>
        </div>
        <h2 id="rev-title"></h2>
        <div class="rev-meta" id="rev-meta"></div>
        <div class="rev-note" id="rev-note"></div>
        <div class="rev-subs" id="rev-subs"></div>
      </div>
    `;
    bd.querySelector('#rev-title').textContent = s.title || __ctx.tr('(ohne Titel)');
    const metaBits = [
      __ctx.tr('Liste: {list}', { list: __ctx.fmtFieldVal('list', s.list) }),
      __ctx.tr('Status: {status}', { status: __ctx.fmtFieldVal('done', s.done) }),
      s.priority ? __ctx.tr('Priorität: P{priority}', { priority: s.priority }) : null,
      s.due ? __ctx.tr('Fällig: {date}', { date: __ctx.fmtDate(s.due) }) : null,
      s.waitingFor ? __ctx.tr('Warte auf: {name}', { name: s.waitingFor }) : null,
      (s.tags || []).length ? __ctx.tr('Tags: {tags}', { tags: s.tags.map((g) => '#' + g).join(' ') }) : null,
    ].filter(Boolean);
    bd.querySelector('#rev-meta').textContent = metaBits.join(' · ');
  
    const noteEl = bd.querySelector('#rev-note');
    if ((s.note || '').trim()) {
      noteEl.innerHTML = s.note;
    } else {
      noteEl.innerHTML = `<div class="c-empty">${__ctx.tr('Keine Beschreibung')}</div>`;
    }
  
    const subsEl = bd.querySelector('#rev-subs');
    const subs = s.subtasks || [];
    if (subs.length) {
      const h = document.createElement('h4');
      h.textContent = __ctx.tr('Unteraufgaben ({done}/{total})', { done: subs.filter((x) => x.done).length, total: subs.length });
      subsEl.appendChild(h);
      for (const sub of subs) {
        const row = document.createElement('div');
        row.className = 'rev-sub-row';
        row.textContent = `[${sub.done ? '✓' : ' '}] ${sub.title || __ctx.tr('(ohne Titel)')}`;
        subsEl.appendChild(row);
      }
    }
  
    document.body.appendChild(bd);
    const close = () => {
      bd.remove();
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    };
    bd.querySelector('#rev-close').onclick = close;
    bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });
    bd.querySelector('#rev-restore').hidden = entry.action === 'delete' || !t.capabilities?.restoreHistory;
    bd.querySelector('#rev-restore').onclick = async () => {
      await __ctx.api.restoreTask(t.id, entry.id);
      await __ctx.loadAllData();
      close();
      __ctx.render();
    };
  }

  return { buildHistory, openRevisionPreview };
}
