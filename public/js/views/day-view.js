'use strict';

import { $, i18n, tr, localDateStr, fmtHours, fmtTime, prioClass, uid } from '../core/format.js';
import { iconSvg } from '../core/icons.js';
import { buildEditor } from '../components/rich-editor.js';
import { consumeSuppressClick } from '../components/drag-state.js';
import { collapsedDayCards } from '../core/state.js';

function byPriority(a, b) {
  return (a.priority || 5) - (b.priority || 5) || a.createdAt.localeCompare(b.createdAt);
}

export function createDayView({
  getData, setView, render, LISTS, dayTasks, dayHours, getHours, toggleWorkDay,
  addComment, getTask, openTask, subBadge, queueMutation, cancelMutation,
  afterTaskCreated, makeDraggable,
}) {
  let pickerOutsideHandler = null; // Klick außerhalb schließt den Add-Picker

function renderDay(main, dateStr) {
  const { done, worked } = dayTasks(dateStr);
  const d = new Date(dateStr + 'T12:00:00');
  const prev = localDateStr(new Date(d.getTime() - 864e5));
  const next = localDateStr(new Date(d.getTime() + 864e5));

  main.innerHTML = `
    <div class="day-head">
      <button class="day-nav" id="d-prev">‹</button>
      <div>
        <h1>${new Intl.DateTimeFormat(i18n.getLocale(), { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(d)}</h1>
        <div class="subtitle">${tr('{done} erledigt · {worked} bearbeitet', { done: done.length, worked: worked.length + ((getData().days[dateStr] || {}).extras || []).length })}</div>
      </div>
      <button class="day-nav" id="d-next">›</button>
      <span class="day-total" id="day-total" title="${tr('Gesamtstunden an diesem Tag (Aufgaben + Sonstiges)')}"></span>
    </div>

    <section class="day-card dc-work" data-card="work">
      <div class="day-card-head" role="button" tabindex="0">
        <span class="dc-chev" aria-hidden="true">▾</span>
        <h3>${iconSvg('wrench', 'icon-working section-icon')}${tr('AUFGABEN')}</h3>
        <span class="dc-spacer"></span>
        <span class="dc-badge" id="worked-total"></span>
        <span class="dc-count" title="${tr('Aufgaben an diesem Tag')}">${worked.length}</span>
      </div>
      <div class="day-card-body">
        <div id="sec-worked"></div>
        <div class="add-work-row">
          <div class="add-picker" id="add-picker">
            <button class="add-toggle" id="add-toggle">${tr('+ Aufgabe zu diesem Tag hinzufügen …')}</button>
            <div class="add-panel" id="add-panel" style="display:none">
              <input id="add-search" placeholder="${tr('Suchen …')}" />
              <div id="add-groups"></div>
            </div>
          </div>
        </div>
      </div>
    </section>
    <section class="day-card dc-extras" data-card="extras">
      <div class="day-card-head" role="button" tabindex="0">
        <span class="dc-chev" aria-hidden="true">▾</span>
        <h3>${iconSvg('globe', 'icon-overview section-icon')}${tr('Sonstiges (ohne Task)')}</h3>
        <span class="dc-spacer"></span>
        <span class="dc-badge" id="extras-total"></span>
        <span class="dc-count" id="extras-count" title="${tr('Einträge ohne Aufgabe')}">${((getData().days[dateStr] || {}).extras || []).length}</span>
      </div>
      <div class="day-card-body">
        <div id="sec-extras"></div>
        <div class="add-extra-row">
          <input id="extra-input" placeholder="${tr('Was war es? z.B. SCRUM RETRO, Meeting, Support … (Enter)')}" />
          <button id="extra-add">${tr('+ Eintrag')}</button>
        </div>
      </div>
    </section>
    <section class="day-card dc-notes" data-card="notes">
      <div class="day-card-head" role="button" tabindex="0">
        <span class="dc-chev" aria-hidden="true">▾</span>
        <h3>${iconSvg('file-text', 'icon-notes section-icon')}${tr('Notizen zum Tag')}</h3>
      </div>
      <div class="day-card-body">
        <div id="day-editor"></div>
      </div>
    </section>
    <section class="day-card dc-done" data-card="done">
      <div class="day-card-head" role="button" tabindex="0">
        <span class="dc-chev" aria-hidden="true">▾</span>
        <h3>${iconSvg('circle-check', 'icon-done section-icon')}${tr('Erledigt an diesem Tag')}</h3>
        <span class="dc-spacer"></span>
        <span class="dc-count" title="${tr('Erledigte Aufgaben')}">${done.length}</span>
      </div>
      <div class="day-card-body">
        <div id="sec-done"></div>
      </div>
    </section>
  `;

  // Karten ein-/ausklappen (Zustand überlebt Re-Renders)
  for (const head of main.querySelectorAll('.day-card-head')) {
    const card = head.parentElement;
    const id = card.dataset.card;
    const apply = () => {
      const collapsed = collapsedDayCards.has(id);
      card.classList.toggle('collapsed', collapsed);
      head.setAttribute('aria-expanded', String(!collapsed));
    };
    apply();
    const toggle = () => {
      if (collapsedDayCards.has(id)) collapsedDayCards.delete(id); else collapsedDayCards.add(id);
      apply();
    };
    head.onclick = toggle;
    head.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    };
  }

  const fill = (elId, arr, isDone) => {
    const el = $(elId);
    if (!arr.length) {
      // Leer: keinen Platzhalter-Strich zeigen, damit Folgezeilen direkt unter der Überschrift stehen
      el.innerHTML = '';
      return;
    }
    for (const t of arr) {
      const row = document.createElement('div');
      row.className = 'mini-task' + (t.done ? ' done' : '');
      const stamp = isDone && t.completedAt ? `<span class="stamp">${fmtTime(t.completedAt)}</span>`
        : `<span class="stamp">in ${LISTS.find((l) => l.id === t.list)?.name || t.list}</span>`;
      const hours = isDone ? '' : `<span class="hours-wrap" title="${tr('Stunden an diesem Tag (Mausrad = ±0,5h)')}">
        <input class="hours-input" type="text" inputmode="decimal" data-id="${t.id}" data-date="${dateStr}"
               value="${fmtHours(getHours(t, dateStr)).slice(0, -1)}" /> h</span>`;
      const cCount = (t.comments || []).filter((c) => c.createdAt.startsWith(dateStr)).length;
      const cBtn = isDone ? '' : `<button class="c-btn${cCount ? ' has-comments' : ''}" title="Kommentare an diesem Tag">${iconSvg('message-square', 'icon-comments button-icon')}${cCount || ''}</button>`;
      const subsBadge = subBadge(t);
      row.innerHTML = `<span class="t"></span>${stamp}${subsBadge}${hours}${cBtn}<button class="mini-x" title="${tr('Aus diesem Tag ausblenden')}">✕</button>`;
      row.querySelector('.t').textContent = t.title;
      row.querySelector('.mini-x').onclick = (e) => {
        e.stopPropagation();
        toggleWorkDay(t, dateStr, false);
        render();
      };
      // Eingabefelder in der Zeile nicht als Drag/Klick auf die Aufgabe werten
      row.querySelector('.hours-input')?.addEventListener('mousedown', (e) => e.stopPropagation());
      row.querySelector('.hours-input')?.addEventListener('click', (e) => e.stopPropagation());
      // Kommentare des gewählten Tages inline auf- und zuklappen
      row.querySelector('.c-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const old = el.querySelector('.mini-comments[data-for="' + t.id + '"]');
        if (old) { old.remove(); return; }
        el.querySelectorAll('.mini-comments').forEach((x) => x.remove());
        const panel = document.createElement('div');
        panel.className = 'mini-comments';
        panel.dataset.for = t.id;
        panel.innerHTML = `<div class="mc-list"></div><div class="mc-input-row"><input placeholder="Kommentar … (Enter)"><button title="Hinzufügen">+</button></div>`;
        row.after(panel);
        const renderPanel = () => {
          const list = panel.querySelector('.mc-list');
          list.innerHTML = '';
          const cs = (t.comments || []).filter((c) => c.createdAt.startsWith(dateStr));
          if (!cs.length) list.innerHTML = '<div class="add-empty">keine Kommentare an diesem Tag</div>';
          for (const c of cs.slice(-5).reverse()) {
            const item = document.createElement('div');
            item.className = 'mc-item';
            const txt = document.createElement('span'); txt.className = 't'; txt.textContent = c.text;
            const stamp = document.createElement('span'); stamp.className = 'stamp'; stamp.textContent = fmtTime(c.createdAt);
            item.append(txt, stamp);
            list.appendChild(item);
          }
          const btn = row.querySelector('.c-btn');
          if (btn) { btn.innerHTML = iconSvg('message-square', 'icon-comments button-icon') + (cs.length || ''); btn.classList.toggle('has-comments', !!cs.length); }
        };
        renderPanel();
        const input = panel.querySelector('input');
        input.focus();
        const add = () => {
          if (!input.value.trim()) return;
          addComment(t, input.value, dateStr);
          input.value = '';
          renderPanel();
        };
        input.onkeydown = (e2) => { if (e2.key === 'Enter') { e2.preventDefault(); add(); } };
        panel.querySelector('button').onclick = add;
        panel.addEventListener('mousedown', (e2) => e2.stopPropagation());
      });
      row.onclick = () => {
        if (consumeSuppressClick()) return;
        openTask(t.id);
      };
      makeDraggable(row, t);
      el.appendChild(row);
    }
  };
  fill('#sec-done', done, true);
  fill('#sec-worked', worked, false);



  // Zeiterfassung: Mausrad = ±0,5h, Tippen frei (auf 0,25h gerundet)
  const updateHoursTotal = () => {
    // Aufgaben-Stunden (Σ an der AUFGABEN-Karte)
    const workedSum = worked.reduce((s, t) => s + getHours(t, dateStr), 0);
    const el = $('#worked-total');
    if (el) el.textContent = workedSum > 0 ? 'Σ ' + fmtHours(workedSum) : '';
    // Gesamtstunden des Tages (Aufgaben + Sonstiges) – groß im Tageskopf
    const total = dayHours(dateStr);
    const tot = $('#day-total');
    if (tot) {
      const empty = !(total > 0);
      tot.classList.toggle('empty', empty);
      tot.innerHTML = `${empty ? '0h' : fmtHours(total)}<small>gesamt</small>`;
    }
  };
  for (const inp of document.querySelectorAll('#sec-worked .hours-input')) {
    const t = getTask(inp.dataset.id);
    if (!t) continue;
    const setHours = (v) => {
      v = Math.max(0, Math.min(24, Math.round(v * 10) / 10));
      t.workHours = t.workHours || {};
      if (v > 0) t.workHours[dateStr] = v; else delete t.workHours[dateStr];
      inp.value = fmtHours(v).slice(0, -1);
      updateHoursTotal();
      queueMutation('work:' + t.id + ':' + dateStr, (opts) =>
        afterTaskCreated(t.id, () => window.api.setWork(t.id, dateStr, v)), 150);
    };
    inp.addEventListener('wheel', (e) => {
      e.preventDefault();
      const cur = parseFloat(inp.value.replace(',', '.')) || 0;
      setHours(cur + (e.deltaY < 0 ? 0.5 : -0.5));
    }, { passive: false });
    inp.addEventListener('change', () => {
      setHours(parseFloat(inp.value.replace(',', '.')) || 0);
    });
  }
  updateHoursTotal();

  // Sonstiges (ohne Task): Titel + Stunden, tages-lokal in getData().days
  const getExtras = () => (getData().days[dateStr] && getData().days[dateStr].extras) || [];
  const updateExtrasTotal = () => {
    const el = $('#extras-total');
    if (el) {
      const sum = getExtras().reduce((s, x) => s + (x.hours || 0), 0);
      el.textContent = sum > 0 ? 'Σ ' + fmtHours(sum) : '';
    }
    const cnt = $('#extras-count');
    if (cnt) cnt.textContent = getExtras().length;
    // Tagessumme (Σ an der AUFGABEN-Überschrift) enthält auch „Sonstiges“ – sofort mitziehen
    updateHoursTotal();
  };
  const fillExtras = () => {
    const el = $('#sec-extras');
    el.innerHTML = '';
    const extras = getExtras();
    if (!extras.length) el.innerHTML = '';
    for (const x of extras) {
      const row = document.createElement('div');
      row.className = 'mini-task extra-row';
      row.innerHTML = `<span class="t"></span>
        <span class="hours-wrap" title="${tr('Stunden (Mausrad = ±0,5h)')}">
          <input class="hours-input extra-hours" type="text" inputmode="decimal" data-xid="${x.id}"
                 value="${fmtHours(x.hours || 0).slice(0, -1)}" /> h</span>
        <button class="mini-x" title="${tr('Eintrag löschen')}">✕</button>`;
      const tEl = row.querySelector('.t');
      tEl.textContent = x.title;
      tEl.contentEditable = 'true';
      tEl.spellcheck = false;
      tEl.oninput = () => {
        x.title = tEl.textContent.trim();
        queueMutation('extra-title:' + x.id, (opts) => window.api.patchExtra(x.id, { title: x.title }, opts));
      };
      tEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); tEl.blur(); } };
      row.querySelector('.mini-x').onclick = () => {
        const dd = getData().days[dateStr];
        dd.extras = (dd.extras || []).filter((z) => z.id !== x.id);
        if (!dd.extras.length) delete dd.extras;
        cancelMutation('extra-title:' + x.id);
        cancelMutation('extra-hours:' + x.id);
        window.api.deleteExtra(x.id).catch((e) => console.error('[deleteExtra]', e));
        render();
      };
      el.appendChild(row);
    }
    for (const inp of el.querySelectorAll('.extra-hours')) {
      const x = getExtras().find((z) => z.id === inp.dataset.xid);
      if (!x) continue;
      const setHours = (v) => {
        v = Math.max(0, Math.min(24, Math.round(v * 10) / 10));
        x.hours = v;
        inp.value = fmtHours(v).slice(0, -1);
        updateExtrasTotal();
        queueMutation('extra-hours:' + x.id, (opts) => window.api.patchExtra(x.id, { hours: x.hours }, opts), 150);
      };
      inp.addEventListener('wheel', (e) => {
        e.preventDefault();
        const cur = parseFloat(inp.value.replace(',', '.')) || 0;
        setHours(cur + (e.deltaY < 0 ? 0.5 : -0.5));
      }, { passive: false });
      inp.addEventListener('change', () => {
        setHours(parseFloat(inp.value.replace(',', '.')) || 0);
      });
    }
    updateExtrasTotal();
  };
  fillExtras();
  const addExtra = () => {
    const v = $('#extra-input').value.trim();
    if (!v) return;
    getData().days[dateStr] = getData().days[dateStr] || {};
    getData().days[dateStr].extras = getData().days[dateStr].extras || [];
    const ex = { id: uid(), title: v, hours: 0 };
    getData().days[dateStr].extras.push(ex);
    window.api.addExtra(dateStr, ex).catch((e) => console.error('[addExtra]', e));
    render();
    $('#extra-input')?.focus();
  };
  $('#extra-add').onclick = addExtra;
  $('#extra-input').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addExtra(); } };

  // Picker: Textsuche + ausklappbare Kategorien (WORKING ON zuerst, danach Trennlinie)
  const GROUP_ORDER = ['working', 'inbox', 'backlog', 'waiting', 'done'];
  const panel = $('#add-panel');
  const toggle = $('#add-toggle');
  const search = $('#add-search');
  const groupsEl = $('#add-groups');

  const renderAddGroups = (q) => {
    const ql = (q || '').trim().toLowerCase();
    const taken = new Set(worked.map((t) => t.id));
    groupsEl.innerHTML = '';
    GROUP_ORDER.forEach((gid, idx) => {
      const meta = LISTS.find((l) => l.id === gid);
      const tasks = getData().tasks
        .filter((t) => t.list === gid && !taken.has(t.id))
        .filter((t) => !ql || (t.title || '').toLowerCase().includes(ql))
        .sort(byPriority);
      if (ql && !tasks.length) return; // bei Suche nur Gruppen mit Treffern zeigen
      const grp = document.createElement('div');
      const open = ql ? true : gid === 'working'; // WORKING ON zuerst ausgeklappt, bei Suche alles
      grp.className = 'add-group' + (open ? ' open' : '');
      const head = document.createElement('div');
      head.className = 'add-group-head';
      head.innerHTML = `<span class="caret-mini">${open ? '▾' : '▸'}</span><span>${iconSvg(meta.icon, `icon-${meta.color} button-icon`)} ${meta.name}</span><span class="kcount">${tasks.length}</span>`;
      const list = document.createElement('div');
      list.className = 'add-group-list';
      list.style.display = open ? '' : 'none';
      if (!tasks.length) {
        list.innerHTML = '<div class="add-empty">keine Treffer</div>';
      } else {
        for (const t of tasks) {
          const item = document.createElement('div');
          item.className = 'add-item';
          item.innerHTML = `<span class="t"></span><span class="prio ${prioClass(t.priority)}">P${t.priority || 5}</span>`;
          item.querySelector('.t').textContent = t.title;
          item.onclick = () => {
            toggleWorkDay(t, dateStr, true);
            render();
          };
          list.appendChild(item);
        }
      }
      head.onclick = () => {
        const isOpen = grp.classList.toggle('open');
        list.style.display = isOpen ? '' : 'none';
        head.querySelector('.caret-mini').textContent = isOpen ? '▾' : '▸';
      };
      grp.appendChild(head);
      grp.appendChild(list);
      groupsEl.appendChild(grp);
      if (gid === 'working') {
        const div = document.createElement('div');
        div.className = 'add-divider';
        groupsEl.appendChild(div);
      }
    });
    if (!groupsEl.children.length) groupsEl.innerHTML = '<div class="add-empty">keine Treffer</div>';
  };

  toggle.onclick = () => {
    const show = panel.style.display === 'none';
    panel.style.display = show ? '' : 'none';
    if (show) { renderAddGroups(''); search.value = ''; search.focus(); }
  };
  search.oninput = () => renderAddGroups(search.value);
  if (pickerOutsideHandler) document.removeEventListener('mousedown', pickerOutsideHandler);
  pickerOutsideHandler = (e) => {
    if (panel.style.display !== 'none' && !$('#add-picker').contains(e.target)) panel.style.display = 'none';
  };
  document.addEventListener('mousedown', pickerOutsideHandler);

  $('#d-prev').onclick = () => { setView({ type: 'day', date: prev }); render(); };
  $('#d-next').onclick = () => { setView({ type: 'day', date: next }); render(); };

  const day = getData().days[dateStr] || (getData().days[dateStr] = { notes: '' });
  buildEditor($('#day-editor'), () => day.notes, (html) => {
    day.notes = html;
    queueMutation('day-notes:' + dateStr, (opts) => window.api.setDayNotes(dateStr, day.notes, opts));
  });
}




  return renderDay;
}
