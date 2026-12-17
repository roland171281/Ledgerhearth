'use strict';

import { api } from '../core/api.js';

import { iconSvg } from '../core/icons.js';
import { $, i18n, tr, fmtDate, fmtDateShort, fmtTime, fmtHours, localDateStr, todayStr, uid } from '../core/format.js';
import { dueDateInfo, parseDueDate } from '../core/due-date.js';
import { buildTextDiffEl } from '../core/history-diff.js';
import { buildEditor } from '../components/rich-editor.js';
import { askConfirm } from '../components/modals.js';
import { startCommentEdit } from '../components/comment-edit.js';
import { consumeSuppressClick, setSuppressNextClick } from '../components/drag-state.js';
import { createFieldSelect } from '../components/field-select.js';

export function createTaskOverlay({
  getData, LISTS, allTagCounts, tagEditor, getTask, isEmptyTask,
  afterTaskCreated, queueMutation, cancelMutation, flushMutations,
  patchTaskRemote, deleteTaskRemote, promoteDraft, discardDraft,
  render, loadAllData, addComment, reopenTask, completeTask,
}) {
  let overlay = null; // { id, isNew, sub }
  let overlayDom = null;

function openTask(id) {
  overlay = { id, isNew: false, sub: null };
  render();
}
function isEmptySubtask(s) {
  return !s.title.trim() && !(s.note || '').trim();
}
function addSubtask(t) {
  if (t._draft) promoteDraft(t); // Unteraufgabe = klare Absicht: Aufgabe jetzt anlegen
  t.subtasks = t.subtasks || [];
  const s = { id: uid(), title: '', done: false, note: '' };
  t.subtasks.push(s);
  afterTaskCreated(t.id, () => api.addSubtask(t.id, s)).catch((e) => console.error('[addSubtask]', e));
  overlay.sub = s.id;
  render();
  $('#sub-title')?.focus();
}
function closeOverlay() {
  if (overlay) {
    const t = getTask(overlay.id);
    if (t && t._draft) {
      if (isEmptyTask(t)) {
        // Everything empty: discard silently, create nothing
        discardDraft(t);
        overlay = null;
        render();
        return;
      }
      // Something entered but no title -> ask
      askConfirm(tr('Kein Titel vergeben – Aufgabe verwerfen?'), () => {
        discardDraft(t);
        overlay = null;
        render();
      }, tr('Löschen'), tr('Zurück'));
      return;
    }
    // Task without a title (also on creation) -> ask
    if (t && !String(t.title || '').trim()) {
      askConfirm(tr('Kein Titel vergeben – Aufgabe löschen?'), () => {
        getData().tasks = getData().tasks.filter((x) => x.id !== t.id);
        deleteTaskRemote(t.id);
        overlay = null;
        render();
      }, 'Löschen', 'Zurück');
      return;
    }
    flushMutations();
    if (t) {
      if (t.subtasks) {
        const removed = t.subtasks.filter((s) => isEmptySubtask(s) && !s.done);
        t.subtasks = t.subtasks.filter((s) => !isEmptySubtask(s) || s.done);
        if (!t.subtasks.length) delete t.subtasks;
        for (const s of removed) {
          cancelMutation('sub-title:' + s.id);
          cancelMutation('sub-note:' + s.id);
          api.deleteSubtask(s.id).catch((e) => console.error('[deleteSubtask]', e));
        }
      }
      if (overlay.isNew && isEmptyTask(t)) {
        getData().tasks = getData().tasks.filter((x) => x.id !== t.id);
        deleteTaskRemote(t.id);
      }
    }
    overlay = null;
  }
  render();
}


function renderOverlay() {
  if (!overlay) {
    if (overlayDom) { overlayDom.root.remove(); overlayDom = null; }
    return;
  }
  const t = getTask(overlay.id);
  if (!t) {
    if (overlayDom) { overlayDom.root.remove(); overlayDom = null; }
    overlay = null;
    return;
  }
  // Same window already open? -> just synchronize (no flicker)
  if (overlayDom && overlayDom.builtFor === t.id && document.contains(overlayDom.root)) {
    syncOverlay(t);
    return;
  }
  if (overlayDom) overlayDom.root.remove();
  buildOverlay(t);
  syncOverlay(t, true);
}

function buildOverlay(t) {
  const root = document.createElement('div');
  root.id = 'overlay-root';
  root.className = 'overlay-backdrop' + (t.accessRole === 'viewer' ? ' task-read-only' : '');
  root.innerHTML = `
    <div class="overlay-card" data-testid="task-overlay">
      <div class="overlay-head">
        <div class="done-pill" id="f-done-pill" title="${tr('Aufgabe erledigen / wiedereröffnen')}">
          <span class="pill-check">✓</span><span class="pill-label">${tr('Erledigt')}</span>
          <input type="date" id="f-done-date" class="pill-date" title="${tr('Erledigt am (änderbar, zählt fürs Tagebuch)')}" />
        </div>
        <span class="wait-control" id="f-wait-control">
          <button class="ghost-btn wait-btn" id="f-wait-btn" title="${tr('Wartet auf jemanden – setzt die Aufgabe nach WAITING')}"></button>
          <button type="button" class="wait-clear" id="f-wait-clear" title="${tr('Wartet-auf-Eintrag entfernen')}" hidden>✕</button>
        </span>
        <input type="text" class="wait-input" id="f-wait-input" placeholder="${tr('Wer wartet? (Enter)')}" style="display:none" />
        <span class="spacer"></span>
        <button class="danger-btn" id="ov-del" data-testid="overlay-delete">${tr('Löschen')}</button>
        <button class="back-btn" id="ov-close" data-testid="overlay-close" title="${tr('Schließen (Esc)')}">✕ ${tr('Schließen')}</button>
      </div>
      <input id="detail-title" data-testid="overlay-title" placeholder="${tr('Titel')}" />
      <div class="fields" id="ov-fields"></div>
      <div class="overlay-body">
        <div class="sub-rail" id="ov-rail" style="display:none"></div>
        <div class="overlay-content" id="ov-content"></div>
      </div>
      <div class="comments-block overlay-comments" id="ov-comments"></div>
      <div class="comments-block overlay-history collapsed" id="ov-history"></div>
    </div>
  `;
  root.addEventListener('mousedown', (e) => { if (e.target === root) closeOverlay(); });
  document.body.appendChild(root);

  const titleEl = root.querySelector('#detail-title');
  titleEl.value = t.title;
  titleEl.oninput = () => {
    t.title = titleEl.value;
    if (t._draft) {
      // The task is really created only once it has a title; before that it is local only
      if (t.title.trim()) promoteDraft(t);
      return;
    }
    queueMutation('task-title:' + t.id, (opts) => patchTaskRemote(t.id, { title: t.title }, opts));
  };
  titleEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#ov-content .editor')?.focus(); } };
  titleEl.title = tr('Klick: Hauptinhalt anzeigen');
  // Clicking the main title = back to the main content (when a subtask is currently open)
  titleEl.addEventListener('mousedown', (e) => {
    if (overlay && overlay.sub) {
      e.preventDefault();
      overlay.sub = null;
      render();
      titleEl.focus();
    }
  });

  root.querySelector('#ov-close').onclick = () => closeOverlay();
  root.querySelector('#ov-del').onclick = () => {
    askConfirm(tr('Aufgabe wirklich löschen?'), () => {
      getData().tasks = getData().tasks.filter((x) => x.id !== t.id);
      deleteTaskRemote(t.id);
      overlay = null;
      render();
    }, tr('Löschen'));
  };

  // Fields (integrated, full width below the title)
  const fieldsEl = root.querySelector('#ov-fields');
  fieldsEl.innerHTML = `
    <button class="ghost-btn" id="ov-add-sub">${tr('＋ Unteraufgabe')}</button>
    <div class="field field-pill select-field" id="f-list-field" title="${tr('Mausrad: Liste wechseln')}">
      <span class="field-label">${tr('Liste')}</span>
      <button type="button" class="field-select-trigger" id="f-list-trigger">
        <span class="field-select-value" id="f-list-value"></span>
        <span class="field-select-caret" aria-hidden="true">▾</span>
      </button>
      <div class="field-menu" id="f-list-menu" hidden></div>
    </div>
    <div class="field field-pill select-field" id="f-prio-field" title="${tr('Mausrad: Priorität ändern')}">
      <span class="field-label">${tr('Priorität')}</span>
      <button type="button" class="field-select-trigger" id="f-prio-trigger">
        <span class="field-select-value" id="f-prio-value"></span>
        <span class="field-select-caret" aria-hidden="true">▾</span>
      </button>
      <div class="field-menu" id="f-prio-menu" hidden></div>
    </div>
    <div class="field field-pill select-field" id="f-project-field">
      <span class="field-label">${tr('Projekt')}</span>
      <button type="button" class="field-select-trigger" id="f-project-trigger">
        <span class="field-select-value" id="f-project-value"></span>
        <span class="field-select-caret" aria-hidden="true">▾</span>
      </button>
      <div class="field-menu" id="f-project-menu" hidden></div>
    </div>
    <div class="field field-pill select-field" id="f-owner-field" hidden>
      <span class="field-label">${tr('Eigentümer')}</span>
      <button type="button" class="field-select-trigger" id="f-owner-trigger">
        <span class="field-select-value" id="f-owner-value"></span>
        <span class="field-select-caret" aria-hidden="true">▾</span>
      </button>
      <div class="field-menu" id="f-owner-menu" hidden></div>
    </div>
    <div class="field field-pill tags-field">
      <span class="field-label">${tr('Tags')}</span>
      <div class="tag-editor" id="f-tags-editor"></div>
    </div>
    <div class="field field-pill due-field">
      <span class="field-label">${tr('Fällig')}</span>
      <div class="due-editor">
        <button type="button" class="due-trigger" id="f-due-trigger" aria-haspopup="dialog" aria-expanded="false" aria-controls="f-due-popover">
          <span class="due-dot" aria-hidden="true"></span>
          <span class="due-trigger-label" id="f-due-label"></span>
          <span class="due-caret" aria-hidden="true">▾</span>
        </button>
        <div class="due-popover" id="f-due-popover" role="dialog" aria-label="${tr('Fälligkeit')}" hidden>
          <label class="due-date-row" for="f-due">
            <span class="due-popover-label">${tr('Fällig am')}</span>
            <input type="date" id="f-due" />
          </label>
          <div class="due-quick" id="f-due-quick">
            <button type="button" data-due-days="0">${tr('Heute')}</button>
            <button type="button" data-due-days="1">${tr('Morgen')}</button>
            <button type="button" data-due-days="7">${tr('Nächste Woche')}</button>
            <button type="button" class="due-clear" id="f-due-clear" data-due-clear="1" title="${tr('Fälligkeit entfernen')}" aria-label="${tr('Fälligkeit entfernen')}" hidden>${iconSvg('trash-2', 'icon-danger button-icon')}</button>
          </div>
        </div>
      </div>
    </div>
  `;

  fieldsEl.querySelector('#ov-add-sub').onclick = () => addSubtask(t);
  const listOptions = () => {
    const options = [
      { value: 'inbox', label: 'INBOX' },
      { value: 'working', label: 'WORKING ON' },
      { value: 'backlog', label: 'BACKLOG' },
      { value: 'waiting', label: 'WAITING' },
    ];
    if (t.list === 'done') options.push({ value: 'done', label: tr('DONE (erledigt)') });
    return options;
  };
  const setList = (value) => {
    const old = t.list;
    t.list = value;
    // WORKING and WAITING remember where the task came from so that clearing
    // the state can return it to the previous list.
    if (t.list === 'working' || t.list === 'waiting') {
      if (old !== t.list) t.prevList = old;
    } else {
      t.prevList = undefined;
    }
    if (t.list !== 'waiting' && t.waitingFor) t.waitingFor = '';
    patchTaskRemote(t.id, { list: t.list, prevList: t.prevList || null, waitingFor: t.waitingFor });
    render();
  };
  const listSelect = createFieldSelect({
    root,
    field: fieldsEl.querySelector('#f-list-field'),
    trigger: fieldsEl.querySelector('#f-list-trigger'),
    menu: fieldsEl.querySelector('#f-list-menu'),
    valueEl: fieldsEl.querySelector('#f-list-value'),
    options: listOptions,
    label: tr('Liste'),
    getValue: () => t.list,
    onSelect: setList,
    isDisabled: () => t.list === 'done',
  });
  const due = fieldsEl.querySelector('#f-due');
  const dueTrigger = fieldsEl.querySelector('#f-due-trigger');
  const dueTriggerLabel = fieldsEl.querySelector('#f-due-label');
  const duePopover = fieldsEl.querySelector('#f-due-popover');
  const dueClear = fieldsEl.querySelector('#f-due-clear');
  const dueLabelOptions = {
    dateShort: fmtDateShort,
    dateLong: fmtDate,
    weekdayShort: (iso) => i18n.formatWeekdayShort(parseDueDate(iso)),
    overdueLabel: tr('Überfällig'),
    todayLabel: tr('Heute'),
    tomorrowLabel: tr('Morgen'),
    dueLabel: tr('Fällig'),
  };
  const updateDueState = () => {
    const info = t.due ? dueDateInfo(t.due, todayStr(), dueLabelOptions) : null;
    const label = info ? info.label : tr('Kein Datum');
    dueTrigger.className = 'due-trigger' + (info ? ` due-${info.state}` : ' due-none');
    dueTriggerLabel.textContent = label;
    dueTrigger.title = info ? info.title : tr('Kein Datum');
    dueTrigger.setAttribute('aria-label', `${tr('Fällig')}: ${label}`);
    dueClear.hidden = !info;
  };
  const openDuePopover = () => {
    if (!duePopover.hidden) return;
    duePopover.hidden = false;
    dueTrigger.setAttribute('aria-expanded', 'true');
    due.focus();
  };
  const closeDuePopover = (focusTrigger = false) => {
    if (duePopover.hidden) return;
    duePopover.hidden = true;
    dueTrigger.setAttribute('aria-expanded', 'false');
    if (focusTrigger) dueTrigger.focus();
  };
  dueTrigger.onclick = (e) => {
    e.stopPropagation();
    if (duePopover.hidden) openDuePopover();
    else closeDuePopover(true);
  };
  duePopover.addEventListener('click', (e) => e.stopPropagation());
  fieldsEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !duePopover.hidden) {
      e.preventDefault();
      e.stopPropagation();
      closeDuePopover(true);
    }
  });
  root.addEventListener('click', (e) => {
    if (!e.target.closest('.due-field')) closeDuePopover();
  });
  const setDue = (value) => {
    t.due = value || '';
    due.value = t.due;
    updateDueState();
    patchTaskRemote(t.id, { due: t.due });
  };
  due.value = t.due || '';
  updateDueState();
  due.onchange = () => setDue(due.value);
  for (const btn of fieldsEl.querySelectorAll('#f-due-quick button')) {
    btn.onclick = () => {
      if (btn.dataset.dueClear) { setDue(''); due.focus(); return; }
      const d = new Date();
      d.setDate(d.getDate() + Number(btn.dataset.dueDays));
      setDue(localDateStr(d));
    };
  }

  const prioOptions = [1, 2, 3, 4, 5].map((n) => ({
    value: String(n),
    label: `${n}${n === 1 ? ' ' + tr('(kritisch)') : n === 5 ? ' ' + tr('(niedrig)') : ''}`,
  }));
  const setPriority = (value) => {
    t.priority = Number(value);
    patchTaskRemote(t.id, { priority: t.priority });
    render();
  };
  const prioSelect = createFieldSelect({
    root,
    field: fieldsEl.querySelector('#f-prio-field'),
    trigger: fieldsEl.querySelector('#f-prio-trigger'),
    menu: fieldsEl.querySelector('#f-prio-menu'),
    valueEl: fieldsEl.querySelector('#f-prio-value'),
    options: prioOptions,
    label: tr('Priorität'),
    getValue: () => String(t.priority || 5),
    onSelect: setPriority,
  });

  // Project: exactly one (or none). Only active projects can be newly
  // assigned; the current finished project stays selectable so it can be
  // kept or cleared (server enforces the same rule on write).
  const projectOptions = () => {
    const opts = [{ value: '', label: tr('Kein Projekt') }];
    for (const p of getData().projects || []) {
      if (p.status === 'active') {
        opts.push({ value: p.id, label: p.name });
      } else if (p.id === t.projectId) {
        opts.push({ value: p.id, label: `${p.name} (${p.status === 'completed' ? tr('abgeschlossen') : tr('archiviert')})` });
      }
    }
    return opts;
  };
  const setProject = (value) => {
    t.projectId = value || null;
    patchTaskRemote(t.id, { projectId: t.projectId });
    render();
  };
  const projectSelect = createFieldSelect({
    root,
    field: fieldsEl.querySelector('#f-project-field'),
    trigger: fieldsEl.querySelector('#f-project-trigger'),
    menu: fieldsEl.querySelector('#f-project-menu'),
    valueEl: fieldsEl.querySelector('#f-project-value'),
    options: projectOptions,
    label: tr('Projekt'),
    getValue: () => t.projectId || '',
    onSelect: setProject,
  });

  const ownerField = fieldsEl.querySelector('#f-owner-field');
  const projectMembers = () => {
    const p = (getData().projects || []).find((x) => x.id === t.projectId);
    return p?.members || [];
  };
  const ownerOptions = () => projectMembers().map((m) => ({
    value: m.id,
    label: m.displayName || m.username || m.id,
  }));
  const setOwner = (value) => {
    if (!value) return;
    t.ownerId = value;
    // The selected task is no longer owned by the current user; refresh the
    // authoritative state so `owned`/access lists do not keep a stale entry.
    t.owned = false;
    const member = ownerOptions().find((m) => m.value === value);
    if (member) t.ownerName = member.label;
    Promise.resolve(patchTaskRemote(t.id, { ownerId: value }))
      .then(() => loadAllData())
      .then(() => render())
      .catch((e) => console.error('[transferTask]', e));
    render();
  };
  const ownerSelect = createFieldSelect({
    root,
    field: ownerField,
    trigger: fieldsEl.querySelector('#f-owner-trigger'),
    menu: fieldsEl.querySelector('#f-owner-menu'),
    valueEl: fieldsEl.querySelector('#f-owner-value'),
    options: ownerOptions,
    label: tr('Eigentümer'),
    getValue: () => t.ownerId || '',
    onSelect: setOwner,
  });

  // Mouse wheel on list / priority / due: change the value directly on the field (like hours in the diary)
  const wheelStep = (el, fn) => el.addEventListener('wheel', (e) => {
    e.preventDefault();
    fn(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  const listTrigger = fieldsEl.querySelector('#f-list-trigger');
  wheelStep(listTrigger, (dir) => {
    if (listTrigger.disabled) return;
    const opts = listOptions();
    const i = opts.findIndex((o) => o.value === t.list);
    const ni = Math.max(0, Math.min(opts.length - 1, i + dir));
    if (ni !== i) setList(opts[ni].value);
  });
  const prioTrigger = fieldsEl.querySelector('#f-prio-trigger');
  wheelStep(prioTrigger, (dir) => {
    const v = Math.max(1, Math.min(5, Number(t.priority || 5) + dir));
    if (String(v) !== String(t.priority || 5)) setPriority(String(v));
  });
  wheelStep(due, (dir) => {
    // Empty = nothing set: the first wheel movement defaults to today,
    // then ±1 day per step
    if (!due.value) { setDue(localDateStr(new Date())); return; }
    const base = new Date(due.value + 'T12:00:00');
    base.setDate(base.getDate() + dir);
    setDue(localDateStr(base));
  });

  tagEditor(fieldsEl.querySelector('#f-tags-editor'), t);

  // Done in the top right: large check + completion timestamp (backdatable)
  const donePill = root.querySelector('#f-done-pill');
  const doneDate = root.querySelector('#f-done-date');
  const syncDone = () => {
    donePill.classList.toggle('on', !!t.done);
    doneDate.style.display = t.done ? '' : 'none';
    if (t.completedAt) doneDate.value = t.completedAt.slice(0, 10);
  };
  syncDone();
  doneDate.addEventListener('click', (e) => e.stopPropagation()); // Datum-Klick = kein Toggle

  // "Waiting for" button in the header: click -> text input -> task to WAITING (empty + Enter = back)
  const waitControl = root.querySelector('#f-wait-control');
  const waitBtn = root.querySelector('#f-wait-btn');
  const waitClear = root.querySelector('#f-wait-clear');
  const waitInput = root.querySelector('#f-wait-input');
  const syncWait = () => {
    waitBtn.innerHTML = `${iconSvg('hourglass', 'icon-waiting button-icon')}<span class="wb-label"></span>`;
    waitBtn.querySelector('.wb-label').textContent = t.waitingFor
      ? tr('Wartet auf: {name}', { name: t.waitingFor })
      : tr('Wartet auf');
    const active = !!t.waitingFor || t.list === 'waiting';
    waitBtn.classList.toggle('on', active);
    waitControl.classList.toggle('on', active);
    waitClear.hidden = !active;
  };
  syncWait();
  waitBtn.onclick = () => {
    waitControl.style.display = 'none';
    waitInput.style.display = '';
    waitInput.value = t.waitingFor || '';
    waitInput.focus();
    waitInput.select();
  };
  waitClear.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    t.waitingFor = '';
    if (t.list === 'waiting') {
      t.list = t.prevList || 'backlog';
      t.prevList = undefined;
    }
    patchTaskRemote(t.id, { waitingFor: '', list: t.list, prevList: t.prevList || null });
    listSelect.update();
    syncWait();
    render();
  };
  const closeWaitInput = () => { waitInput.style.display = 'none'; waitControl.style.display = ''; syncWait(); };
  waitInput.onkeydown = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeWaitInput(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = waitInput.value.trim();
    t.waitingFor = v;
    if (v) {
      if (t.list !== 'waiting') { t.prevList = t.list; t.list = 'waiting'; }
    } else if (t.list === 'waiting') {
      // Empty entry = waiting ended -> back to the previous list
      t.list = t.prevList || 'backlog';
      t.prevList = undefined;
    }
    patchTaskRemote(t.id, { waitingFor: t.waitingFor, list: t.list, prevList: t.prevList || null });
    listSelect.update();
    closeWaitInput();
    render();
  };
  waitInput.onblur = closeWaitInput;
  donePill.onclick = (e) => {
    if (e.target === doneDate) return;
    if (t.done) reopenTask(t); else completeTask(t);
    syncDone();
    render();
  };
  doneDate.onchange = () => {
    if (!doneDate.value || !t.done) return;
    const oldTime = (t.completedAt || '').includes('T') ? t.completedAt.split('T')[1] : new Date().toTimeString().slice(0, 8);
    t.completedAt = doneDate.value + 'T' + oldTime;
    patchTaskRemote(t.id, { completedAt: t.completedAt });
    render();
  };

  // Comments - outside the scrollable content, always visible
  buildComments(root.querySelector('#ov-comments'), t);

  // Trac history - collapsed by default, loads when expanded
  buildHistory(root.querySelector('#ov-history'), t);

  const card = root.querySelector('.overlay-card');
  overlayDom = {
    root, card,
    titleEl,
    railEl: root.querySelector('#ov-rail'),
    contentEl: root.querySelector('#ov-content'),
    builtFor: t.id,
    shownSub: undefined,
    syncDone,
    syncWait,
    syncDue: updateDueState,
    dueEl: due,
    listSelect,
    prioSelect,
    projectSelect,
    ownerSelect,
    ownerField,
  };

  if (overlay && overlay.isNew) titleEl.focus();
}

// Reorder subtasks in the rail with the mouse (manual, robust under Wayland/X11)
function makeSubDraggable(item, rail, t, s) {
  item.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.cb, .rx')) return; // Häkchen/Löschen draggen nicht
    let active = false, ghost = null;
    const startX = e.clientX, startY = e.clientY;
    const clearMarks = () => {
      for (const x of rail.querySelectorAll('.rail-item')) x.classList.remove('drop-above', 'drop-below');
    };
    const onMove = (ev) => {
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        active = true;
        setSuppressNextClick(true);
        ghost = document.createElement('div');
        ghost.className = 'drag-ghost';
        ghost.textContent = s.title || '(ohne Titel)';
        document.body.appendChild(ghost);
        item.classList.add('dragging');
        window.getSelection()?.removeAllRanges();
      }
      ghost.style.left = (ev.clientX + 14) + 'px';
      ghost.style.top = (ev.clientY + 10) + 'px';
      clearMarks();
      const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.rail-item');
      if (hit && hit !== item && hit.dataset.sub) {
        const r = hit.getBoundingClientRect();
        const before = ev.clientY < r.top + r.height / 2;
        hit.classList.add(before ? 'drop-above' : 'drop-below');
      }
      ev.preventDefault();
    };
    const onUp = (ev) => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      ghost?.remove();
      item.classList.remove('dragging');
      clearMarks();
      if (!active) return; // normaler Klick -> Auswahl
      setSuppressNextClick(false); // Flag nicht auf den nächsten Klick durchschleppen
      const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.rail-item');
      if (hit && hit !== item && hit.dataset.sub) {
        const r = hit.getBoundingClientRect();
        const before = ev.clientY < r.top + r.height / 2;
        const fromIdx = t.subtasks.findIndex((x) => x.id === s.id);
        let toIdx = t.subtasks.findIndex((x) => x.id === hit.dataset.sub);
        if (fromIdx >= 0 && toIdx >= 0) {
          const [moved] = t.subtasks.splice(fromIdx, 1);
          if (fromIdx < toIdx) toIdx--;
          if (!before) toIdx++;
          t.subtasks.splice(toIdx, 0, moved);
          afterTaskCreated(t.id, () => api.reorderSubtasks(t.id, t.subtasks.map((x) => x.id)))
            .catch((e) => console.error('[reorderSubtasks]', e));
        }
      }
      render();
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

// Tag editor in the overlay: chips + suggestion dropdown (one source: allTagCounts)

// Synchronize without rebuilding the window: title, rail, content
function syncOverlay(t, forceContent) {
  if (!overlayDom || !document.contains(overlayDom.root)) return;
  const subs = t.subtasks || [];

  // Update the title only when it is not currently being edited
  if (document.activeElement !== overlayDom.titleEl && overlayDom.titleEl.value !== t.title) {
    overlayDom.titleEl.value = t.title;
  }
  overlayDom.card.classList.toggle('sub-open', !!overlay.sub);

  // Keep the done/waiting status and list select in sync
  overlayDom.syncDone && overlayDom.syncDone();
  overlayDom.syncWait && overlayDom.syncWait();
  overlayDom.listSelect && overlayDom.listSelect.update();
  overlayDom.prioSelect && overlayDom.prioSelect.update();
  overlayDom.projectSelect && overlayDom.projectSelect.update();
  if (overlayDom.ownerField) {
    const p = (getData().projects || []).find((x) => x.id === t.projectId);
    const show = !!p && (p.members || []).length > 1;
    overlayDom.ownerField.hidden = !show;
    if (show) overlayDom.ownerSelect && overlayDom.ownerSelect.update();
  }
  if (overlayDom.dueEl && document.activeElement !== overlayDom.dueEl && overlayDom.dueEl.value !== (t.due || '')) {
    overlayDom.dueEl.value = t.due || '';
  }
  overlayDom.syncDue && overlayDom.syncDue();

  // Rail (small - redrawn on every sync without losing focus)
  const rail = overlayDom.railEl;
  rail.style.display = subs.length ? '' : 'none';
  rail.innerHTML = '';
  if (subs.length) {
    // "Overview" = back to the main task (top, with a divider below)
    const ov = document.createElement('div');
    ov.className = 'rail-item overview' + (!overlay.sub ? ' sel' : '');
    ov.innerHTML = `<span class="t"><b>${tr('Übersicht')}</b></span>`;
    ov.onclick = () => { overlay.sub = null; render(); };
    rail.appendChild(ov);
    rail.insertAdjacentHTML('beforeend', `<div class="rail-sep"></div><div class="rail-label">${tr('Unteraufgaben')}</div>`);
    const ordered = [...subs].sort((a, b) => (a.done === b.done) ? 0 : (a.done ? 1 : -1));
    for (const s of ordered) {
      const item = document.createElement('div');
      item.className = 'rail-item' + (s.done ? ' done' : '') + (overlay.sub === s.id ? ' sel' : '');
      item.dataset.sub = s.id;
      item.innerHTML = `<span class="cb${s.done ? ' on' : ''}" title="${tr('Unteraufgabe erledigen / wiedereröffnen')}"></span><span class="t"></span><span class="rx" title="${tr('Unteraufgabe löschen')}">✕</span>`;
      item.querySelector('.t').textContent = s.title || tr('(ohne Titel)');
      item.querySelector('.cb').onclick = (e) => {
        e.stopPropagation();
        s.done = !s.done;
        afterTaskCreated(t.id, () => api.patchSubtask(s.id, { done: s.done }))
          .catch((e) => console.error('[patchSubtask]', e));
        render();
      };
      item.querySelector('.rx').onclick = (e) => {
        e.stopPropagation();
        t.subtasks = (t.subtasks || []).filter((x) => x.id !== s.id);
        if (overlay.sub === s.id) overlay.sub = null;
        cancelMutation('sub-title:' + s.id);
        cancelMutation('sub-note:' + s.id);
        api.deleteSubtask(s.id).catch((e) => console.error('[deleteSubtask]', e));
        render();
      };
      item.onclick = () => {
        if (consumeSuppressClick()) return;
        overlay.sub = s.id;
        render();
      };
      makeSubDraggable(item, rail, t, s);
      rail.appendChild(item);
    }
    const add = document.createElement('div');
    add.className = 'addsub';
    add.textContent = tr('＋ Unteraufgabe');
    add.onclick = () => addSubtask(t);
    rail.appendChild(add);
    const ndone = subs.filter((s) => s.done).length;
    rail.insertAdjacentHTML('beforeend', `<div class="prog">${ndone === subs.length ? tr('Fertig? → „Erledigt" oben setzen') : tr('{done}/{total} erledigt', { done: ndone, total: subs.length })}</div>`);
  }

  // Swap content only when the selection has changed
  const wantedSub = overlay.sub || null;
  if (forceContent || overlayDom.shownSub !== wantedSub) {
    overlayDom.shownSub = wantedSub;
    buildContent(t, subs.find((s) => s.id === wantedSub) || null);
  }
}

// Content on the right (scrollable): main description or subtask.
// Comments live outside (always visible at the bottom edge of the window).
function buildContent(t, s) {
  const c = overlayDom.contentEl;
  c.innerHTML = '';
  if (s) {
    c.innerHTML = `
      <input id="sub-title" placeholder="${tr('Titel der Unteraufgabe')}" />
      <div id="editor-wrap"></div>
      <div class="editor-hint">${tr('Bilder einfügen: Strg+V (Screenshot kopieren) oder Datei hierher ziehen')}</div>
    `;
    const title = c.querySelector('#sub-title');
    title.value = s.title;
    title.oninput = () => {
      s.title = title.value;
      queueMutation('sub-title:' + s.id, (opts) =>
        afterTaskCreated(t.id, () => api.patchSubtask(s.id, { title: s.title }, opts))
      );
      // Keep the rail row in sync live (without re-render so focus/selection stays)
      const railT = document.querySelector(`.rail-item[data-sub="${s.id}"] .t`);
      if (railT) railT.textContent = s.title || tr('(ohne Titel)');
    };
    title.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!title.value.trim()) {
          // Empty row + Enter = done: back to the main content
          t.subtasks = (t.subtasks || []).filter((x) => x.id !== s.id);
          overlay.sub = null;
          cancelMutation('sub-title:' + s.id);
          cancelMutation('sub-note:' + s.id);
          api.deleteSubtask(s.id).catch((e) => console.error('[deleteSubtask]', e));
          render();
          return;
        }
        c.querySelector('.editor')?.focus();
      }
    };
    buildEditor(c.querySelector('#editor-wrap'), () => s.note, (html) => {
      s.note = html;
      queueMutation('sub-note:' + s.id, (opts) =>
        afterTaskCreated(t.id, () => api.patchSubtask(s.id, { note: s.note }, opts))
      );
    }, { getProjectId: () => t.projectId });
    return;
  }

  // Main content
  c.innerHTML = `
    <div id="editor-wrap"></div>
    <div class="editor-hint">Bilder einfügen: Strg+V (Screenshot kopieren) oder Datei hierher ziehen</div>
  `;
  buildEditor(c.querySelector('#editor-wrap'), () => t.note, (html) => {
    t.note = html;
    queueMutation('task-note:' + t.id, (opts) => patchTaskRemote(t.id, { note: t.note }, opts));
  }, { getProjectId: () => t.projectId });
  // "created on" on the right in the editor toolbar next to the image buttons
  c.querySelector('#editor-wrap .toolbar')?.insertAdjacentHTML('beforeend',
    `<span class="created-at" title="${tr('Angelegt am')}">${tr('angelegt: {time}', { time: fmtTime(t.createdAt) })}</span>`);
}

// Comments: separate area below the content - independent of the selection
function buildComments(c, t) {
  c.innerHTML = `
    <h3 id="c-toggle" title="${tr('Ein-/Ausklappen')}">${iconSvg('message-square', 'icon-comments section-icon')}${tr('Kommentare')} <span class="kcount" id="c-count"></span><span class="c-caret">▾</span></h3>
    <div class="c-body" id="c-body">
      <div class="c-list" id="c-list"></div>
      <div class="c-input-row">
        <input id="c-input" placeholder="${tr('Kommentar schreiben … (Enter)')}" />
        <button id="c-add" title="${tr('Kommentar hinzufügen')}">+</button>
      </div>
    </div>
  `;
  const renderComments = () => {
    const list = c.querySelector('#c-list');
    if (!list) return;
    list.innerHTML = '';
    const cs = t.comments || [];
    c.querySelector('#c-count').textContent = cs.length ? String(cs.length) : '';
    if (!cs.length) {
      list.innerHTML = `<div class="c-empty">${tr('Noch keine Kommentare')}</div>`;
      return;
    }
    for (const co of cs) {
      const item = document.createElement('div');
      item.className = 'c-item';
      const txt = document.createElement('span');
      txt.className = 'c-text';
      txt.textContent = co.text;
      const stamp = document.createElement('span');
      stamp.className = 'stamp';
      stamp.textContent = fmtTime(co.createdAt);
      const edit = document.createElement('button');
      edit.className = 'comment-edit-btn';
      edit.title = tr('Kommentar bearbeiten');
      edit.innerHTML = iconSvg('pencil-line', 'button-icon');
      edit.onmousedown = (e) => e.preventDefault();
      edit.onclick = (e) => {
        e.preventDefault();
        startCommentEdit({ item, comment: co, textEl: txt, rerender: renderComments });
      };
      const del = document.createElement('button');
      del.className = 'mini-x';
      del.title = tr('Kommentar löschen');
      del.textContent = '✕';
      del.onclick = () => {
        t.comments = (t.comments || []).filter((x) => x.id !== co.id);
        api.deleteComment(co.id).catch((e) => console.error('[deleteComment]', e));
        renderComments();
      };
      item.append(txt, stamp, edit, del);
      list.appendChild(item);
    }
  };
  renderComments();
  c.querySelector('#c-add').onclick = () => { addComment(t, c.querySelector('#c-input').value); c.querySelector('#c-input').value = ''; renderComments(); };
  c.querySelector('#c-input').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); c.querySelector('#c-add').click(); } };
  c.querySelector('#c-toggle').onclick = () => c.classList.toggle('collapsed');
}

/* ---------- Task history (Trac style) ---------- */

const HISTORY_FIELD_LABELS = {
  title: 'Titel',
  list: 'Liste',
  done: 'Status',
  completedAt: 'Erledigt-Datum',
  waitingFor: 'Warte auf',
  due: 'Fällig',
  priority: 'Priorität',
  tags: 'Tags',
  note: 'Beschreibung',
  subtasks: 'Unteraufgaben',
  work: 'Arbeitstage/Stunden',
  created: 'Erstellt',
  deleted: 'Gelöscht',
  restored: 'Wiederhergestellt',
};

function fmtFieldVal(k, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (k === 'list') return LISTS.find((l) => l.id === v)?.name || String(v);
  if (k === 'done') return v ? tr('Erledigt') : tr('Offen');
  if (k === 'priority') return v ? 'P' + v : '—';
  if (k === 'due') return fmtDate(v);
  if (k === 'completedAt') return fmtTime(v);
  if (k === 'tags') return (v || []).length ? v.map((g) => '#' + g).join(' ') : '—';
  if (k === 'subtasks') return tr('{done}/{total} erledigt', { done: (v || []).filter((s) => s.done).length, total: (v || []).length });
  if (k === 'work') {
    const days = (v && v.workDays) || [];
    const hrs = (v && v.workHours) || {};
    return days.length ? days.map((d) => hrs[d] ? `${d} (${fmtHours(hrs[d])})` : d).join(', ') : '—';
  }
  return String(v);
}

function buildHistory(c, t) {
  c.innerHTML = `
    <h3 id="h-toggle" title="${tr('Änderungshistorie ein-/ausklappen')}">${iconSvg('history', 'icon-history section-icon')}${tr('Verlauf')} <span class="kcount" id="h-count"></span><span class="c-caret">▾</span></h3>
    <div class="c-body" id="h-body">
      <div class="h-list" id="h-list"><div class="c-empty">${tr('Zum Laden aufklappen …')}</div></div>
    </div>
  `;
  let loaded = false;
  const refresh = async () => {
    const listEl = c.querySelector('#h-list');
    if (!listEl) return;
    listEl.innerHTML = `<div class="c-empty">${tr('Lade Verlauf …')}</div>`;
    try {
      const { history } = await api.getTaskHistory(t.id);
      loaded = true;
      const cntEl = c.querySelector('#h-count');
      if (cntEl) cntEl.textContent = history.length ? String(history.length) : '';
      listEl.innerHTML = '';
      if (!history.length) {
        listEl.innerHTML = `<div class="c-empty">${tr('Noch keine Änderungen protokolliert')}</div>`;
        return;
      }
      for (const entry of history) {
        const item = document.createElement('div');
        item.className = 'h-item';
        const head = document.createElement('div');
        head.className = 'h-head';
        const meta = document.createElement('span');
        meta.className = 'h-meta';
        meta.textContent = `#${entry.rev} · ${fmtTime(entry.changedAt)} · ${entry.actor}`;
        const btns = document.createElement('span');
        btns.className = 'h-btns';
        const viewBtn = document.createElement('button');
        viewBtn.textContent = tr('Ansehen');
        viewBtn.onclick = () => openRevisionPreview(t, entry);
        btns.appendChild(viewBtn);
        if (entry.rev < history[0].rev) {
          const restBtn = document.createElement('button');
          restBtn.textContent = tr('Wiederherstellen');
          restBtn.onclick = () => {
            askConfirm(tr('Revision #{rev} vom {date} wiederherstellen?', { rev: entry.rev, date: fmtTime(entry.changedAt) }), async () => {
              await api.restoreTask(t.id, entry.rev);
              await loadAllData();
              render();
              if (!c.classList.contains('collapsed')) refresh();
            }, tr('Wiederherstellen'));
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
          lbl.textContent = tr(HISTORY_FIELD_LABELS[k] || k) + ': ';
          row.appendChild(lbl);
          if (k === 'note') {
            row.appendChild(buildTextDiffEl(delta.old, delta.new));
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
            sp.textContent = `${fmtFieldVal(k, delta.old)} → ${fmtFieldVal(k, delta.new)}`;
            row.appendChild(sp);
          }
          changesBox.appendChild(row);
        }
        item.appendChild(changesBox);
        listEl.appendChild(item);
      }
    } catch (err) {
      listEl.innerHTML = `<div class="c-empty">${tr('Fehler: {message}', { message: i18n.errorMessage(err) })}</div>`;
    }
  };
  c.querySelector('#h-toggle').onclick = () => {
    const collapsed = c.classList.toggle('collapsed');
    if (!collapsed && !loaded) refresh();
  };
  c._refreshHistory = refresh;
}

function openRevisionPreview(t, entry) {
  document.querySelector('.rev-preview-backdrop')?.remove();
  const s = entry.snapshot || {};
  const bd = document.createElement('div');
  bd.className = 'confirm-backdrop rev-preview-backdrop';
  bd.innerHTML = `
    <div class="rev-preview-box">
      <div class="rev-banner">
        <span>${iconSvg('clock', 'icon-accent button-icon')}${tr('Vorschau Revision #{rev} · {time} ({actor})', { rev: entry.rev, time: fmtTime(entry.changedAt), actor: entry.actor })}</span>
        <span class="spacer"></span>
        <button id="rev-restore">${tr('Diesen Stand wiederherstellen')}</button>
        <button id="rev-close">${tr('Schließen')}</button>
      </div>
      <h2 id="rev-title"></h2>
      <div class="rev-meta" id="rev-meta"></div>
      <div class="rev-note" id="rev-note"></div>
      <div class="rev-subs" id="rev-subs"></div>
    </div>
  `;
  bd.querySelector('#rev-title').textContent = s.title || tr('(ohne Titel)');
  const metaBits = [
    tr('Liste: {list}', { list: fmtFieldVal('list', s.list) }),
    tr('Status: {status}', { status: fmtFieldVal('done', s.done) }),
    s.priority ? tr('Priorität: P{priority}', { priority: s.priority }) : null,
    s.due ? tr('Fällig: {date}', { date: fmtDate(s.due) }) : null,
    s.waitingFor ? tr('Warte auf: {name}', { name: s.waitingFor }) : null,
    (s.tags || []).length ? tr('Tags: {tags}', { tags: s.tags.map((g) => '#' + g).join(' ') }) : null,
  ].filter(Boolean);
  bd.querySelector('#rev-meta').textContent = metaBits.join(' · ');

  const noteEl = bd.querySelector('#rev-note');
  if ((s.note || '').trim()) {
    noteEl.innerHTML = s.note;
  } else {
    noteEl.innerHTML = `<div class="c-empty">${tr('Keine Beschreibung')}</div>`;
  }

  const subsEl = bd.querySelector('#rev-subs');
  const subs = s.subtasks || [];
  if (subs.length) {
    const h = document.createElement('h4');
    h.textContent = tr('Unteraufgaben ({done}/{total})', { done: subs.filter((x) => x.done).length, total: subs.length });
    subsEl.appendChild(h);
    for (const sub of subs) {
      const row = document.createElement('div');
      row.className = 'rev-sub-row';
      row.textContent = `[${sub.done ? '✓' : ' '}] ${sub.title || tr('(ohne Titel)')}`;
      subsEl.appendChild(row);
    }
  }

  document.body.appendChild(bd);
  const close = () => bd.remove();
  bd.querySelector('#rev-close').onclick = close;
  bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });
  bd.querySelector('#rev-restore').onclick = async () => {
    await api.restoreTask(t.id, entry.rev);
    await loadAllData();
    close();
    render();
  };
}

async function openTrashModal() {
  document.querySelector('.trash-backdrop')?.remove();
  const bd = document.createElement('div');
  bd.className = 'confirm-backdrop trash-backdrop';
  bd.innerHTML = `
    <div class="account-box">
      <div class="account-head">
        <h3>${iconSvg('trash-2', 'icon-danger section-icon')}${tr('Papierkorb (gelöschte Aufgaben)')}</h3>
        <button class="acc-close" title="${tr('Schließen')}">✕</button>
      </div>
      <div id="trash-list" class="tok-list">${tr('Lade …')}</div>
    </div>
  `;
  document.body.appendChild(bd);
  const close = () => bd.remove();
  bd.querySelector('.acc-close').onclick = close;
  bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });

  const listEl = bd.querySelector('#trash-list');
  try {
    const { deleted } = await api.listTrash();
    if (!deleted.length) {
      listEl.innerHTML = `<div class="c-empty">${tr('Papierkorb ist leer')}</div>`;
      return;
    }
    listEl.innerHTML = '';
    for (const item of deleted) {
      const row = document.createElement('div');
      row.className = 'tok-row';
      const info = document.createElement('span');
      info.className = 'tok-info';
      info.textContent = tr('{title} · gelöscht {time} ({actor})', {
        title: (item.snapshot && item.snapshot.title) || tr('(ohne Titel)'),
        time: fmtTime(item.deletedAt),
        actor: item.actor,
      });
      const btn = document.createElement('button');
      btn.className = 'acc-btn';
      btn.textContent = tr('Wiederherstellen');
      btn.onclick = async () => {
        await api.restoreTask(item.taskId, item.rev);
        await loadAllData();
        close();
        render();
      };
      row.append(info, btn);
      listEl.appendChild(row);
    }
  } catch (err) {
    listEl.textContent = i18n.errorMessage(err);
  }
}



  function getOverlay() { return overlay; }
  function setOverlay(next) { overlay = next; }
  function addSubtaskToCurrent() {
    if (!overlay) return false;
    const t = getTask(overlay.id);
    if (!t) return false;
    addSubtask(t);
    return true;
  }

  return { openTask, closeOverlay, renderOverlay, getOverlay, setOverlay, openTrashModal, addSubtaskToCurrent };
}
