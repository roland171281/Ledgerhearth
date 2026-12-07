/* myTODOs – Renderer */
'use strict';

/* ---------- State ---------- */
let data = { tasks: [], days: {} };
let view = { type: 'list', list: 'inbox' };
let filterTags = [];
let filterPanelOpen = false;      // Tag-Filter-Popover offen?
let filterTagQuery = '';          // Suchtext im Tag-Popover
let refocusFilterSearch = false;  // nach dem Re-Render Fokus ins Popover legen
let diaryOpen = localStorage.getItem('diaryOpen') !== '0';
const collapsedDayCards = new Set(); // Tagesansicht: eingeklappte Karten (work/extras/notes/done)
let selHandler = null; // selectionchange-Listener des aktiven Editors
let pickerOutsideHandler = null; // Klick außerhalb schließt den Add-Picker
let currentUser = null;
const pendingMutations = new Map(); // key -> { timer, fn }
const pendingTaskCreates = new Map(); // taskId -> Promise

function afterTaskCreated(taskId, fn) {
  const pending = pendingTaskCreates.get(taskId);
  if (pending) return pending.then(fn, fn);
  return fn();
}

function queueMutation(key, fn, delay = 300) {
  const prev = pendingMutations.get(key);
  if (prev) clearTimeout(prev.timer);
  const entry = {
    fn,
    timer: setTimeout(() => {
      pendingMutations.delete(key);
      Promise.resolve(fn()).catch((e) => console.error('[Save]', e));
    }, delay),
  };
  pendingMutations.set(key, entry);
}

function cancelMutation(key) {
  const prev = pendingMutations.get(key);
  if (prev) {
    clearTimeout(prev.timer);
    pendingMutations.delete(key);
  }
}

function flushMutations() {
  for (const [key, entry] of [...pendingMutations.entries()]) {
    clearTimeout(entry.timer);
    pendingMutations.delete(key);
    Promise.resolve(entry.fn({ keepalive: true })).catch(() => {});
  }
}

window.addEventListener('beforeunload', flushMutations);

function patchTaskRemote(taskId, patch, opts) {
  // Entwurf (noch ohne Titel): nur lokal ändern – Remote-Aufruf folgt mit der Erzeugung
  if (draftTask && draftTask.id === taskId) return Promise.resolve();
  return afterTaskCreated(taskId, () => window.api.patchTask(taskId, patch, opts)).catch((e) => console.error('[patchTask]', e));
}

/* Draft → echte Aufgabe: lokal vorbereitetes Task auf den Server legen */
function promoteDraft(t) {
  if (!t || !t._draft) return;
  t._draft = false;
  draftTask = null;
  data.tasks.unshift(t);
  const p = window.api.createTask(t)
    .catch((e) => console.error('[createTask]', e))
    .finally(() => { if (pendingTaskCreates.get(t.id) === p) pendingTaskCreates.delete(t.id); });
  pendingTaskCreates.set(t.id, p);
}

/* Draft verwerfen (ohne Titel geschlossen): queued Mutations abbrechen, nichts anlegen */
function discardDraft(t) {
  draftTask = null;
  pendingTaskCreates.delete(t.id);
  for (const key of [...pendingMutations.keys()]) {
    if (key.includes(t.id)) cancelMutation(key);
  }
}

function deleteTaskRemote(taskId) {
  const dt = getTask(taskId);
  if (dt && dt._draft) { discardDraft(dt); return Promise.resolve(); }
  cancelMutation('task-title:' + taskId);
  cancelMutation('task-wait:' + taskId);
  cancelMutation('task-note:' + taskId);
  return afterTaskCreated(taskId, () => window.api.deleteTask(taskId)).catch((e) => console.error('[deleteTask]', e));
}

const LISTS = [
  { id: 'inbox',   name: 'INBOX',      icon: 'inbox',            color: 'inbox' },
  { id: 'working', name: 'WORKING ON', icon: 'wrench',           color: 'working' },
  { id: 'backlog', name: 'BACKLOG',    icon: 'layers',           color: 'backlog' },
  { id: 'waiting', name: 'WAITING',    icon: 'hourglass',        color: 'waiting' },
  { id: 'done',    name: 'DONE',       icon: 'circle-check',     color: 'done' },
  { id: 'kanban',  name: 'OVERVIEW',   icon: 'layout-dashboard', color: 'overview' },
  { id: 'diary',   name: 'DIARY',      icon: 'calendar-days',    color: 'diary' },
];

const ICON_PATHS = {
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z"/>',
  layers: '<path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  hourglass: '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22"/><path d="M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
  'circle-check': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  'layout-dashboard': '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  'calendar-days': '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/><path d="M16 18h.01"/>',
  tag: '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><path d="M7 7h.01"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
  filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54z"/>',
  play: '<path d="m6 4 14 8-14 8V4z"/>',
  'trash-2': '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  'message-square': '<path d="M21 15a4 4 0 0 1-4 4H7l-4 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h8"/>',
  'list-checks': '<path d="m3 17 2 2 4-4"/><path d="M13 18h8"/><path d="M13 12h8"/><path d="M13 6h8"/><path d="M3 6h.01"/><path d="M3 12h.01"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2-3z"/><circle cx="12" cy="13" r="3"/>',
  'user-round': '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
  sparkles: '<path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z"/><path d="m19 14 1.2 2.8L23 18l-2.8 1.2L19 22l-1.2-2.8L15 18l2.8-1.2L19 14z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moon: '<path d="M20.9 13A9 9 0 0 1 11 3.1a9 9 0 1 0 9.9 9.9Z"/>',
  'pencil-line': '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/><path d="m15 5 4 4"/>',
};

function iconSvg(name, classNames = '') {
  const paths = ICON_PATHS[name];
  if (!paths) throw new Error(`Unbekanntes Icon: ${name}`);
  return `<svg class="ui-icon${classNames ? ` ${classNames}` : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const $ = (sel) => document.querySelector(sel);
const i18n = window.i18n;
const tr = (key, vars) => i18n.t(key, vars);
const trn = (key, count, vars) => i18n.tn(key, count, vars);
const uid = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const todayStr = () => localDateStr(new Date());
function localDateStr(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function fmtDate(iso) { return i18n.formatDate(iso); }

/* Kurzes Datum für Listen: „23.12.“, nur bei anderem Jahr mit Jahr */
function fmtDateShort(iso) { return i18n.formatDateShort(iso); }
function fmtTime(isoTs) { return i18n.formatTime(isoTs); }

/* ---------- Persistenz ---------- */
// Mutationen werden granular über window.api an den Server gesendet.

/* ---------- Aufgaben ---------- */
function addTask(title, list, draft = false) {
  const t = {
    id: uid(),
    title,
    list,
    done: false,
    createdAt: new Date().toISOString(),
    completedAt: null,
    waitingFor: '',
    due: '',
    note: '',
    tags: [],
    priority: 5,
    prevList: list === 'working' ? 'backlog' : list,
  };
  if (draft) {
    // Entwurf: existiert nur lokal, wird erst bei Titel-Eingabe wirklich erzeugt
    t._draft = true;
    draftTask = t;
    return t;
  }
  data.tasks.unshift(t);
  const p = window.api.createTask(t)
    .catch((e) => console.error('[createTask]', e))
    .finally(() => { if (pendingTaskCreates.get(t.id) === p) pendingTaskCreates.delete(t.id); });
  pendingTaskCreates.set(t.id, p);
  return t;
}
function getTask(id) { return draftTask && draftTask.id === id ? draftTask : data.tasks.find((t) => t.id === id); }
function tasksIn(list) {
  if (list === 'done') return data.tasks.filter((t) => t.list === 'done');
  return data.tasks.filter((t) => t.list === list && !t.done);
}
function doneCount(list) { return data.tasks.filter((t) => t.list === list && t.done).length; }

// Arbeit protokollieren: workDays = Tage, an denen an der Aufgabe gearbeitet wurde
function toggleWorkDay(t, dateStr, on) {
  t.workDays = t.workDays || [];
  const has = t.workDays.includes(dateStr);
  if (on && !has) {
    t.workDays.push(dateStr);
    afterTaskCreated(t.id, () => window.api.setWork(t.id, dateStr, getHours(t, dateStr))).catch((e) => console.error('[setWork]', e));
  }
  if (!on && has) {
    t.workDays = t.workDays.filter((d) => d !== dateStr);
    if (t.workHours) delete t.workHours[dateStr]; // Stunden mit entfernen
    cancelMutation('work:' + t.id + ':' + dateStr);
    afterTaskCreated(t.id, () => window.api.deleteWork(t.id, dateStr)).catch((e) => console.error('[deleteWork]', e));
  }
}
function getHours(t, dateStr) {
  return (t.workHours && t.workHours[dateStr]) || 0;
}
// Summe der Stunden eines Tages über alle Aufgaben
function dayHours(dateStr) {
  const taskSum = data.tasks.reduce((sum, t) =>
    sum + ((t.workDays || []).includes(dateStr) ? getHours(t, dateStr) : 0), 0);
  const extras = (data.days[dateStr] && data.days[dateStr].extras) || [];
  return taskSum + extras.reduce((s, x) => s + (x.hours || 0), 0);
}
function fmtHours(h) {
  // Always exactly one decimal, localized (e.g. "2,0h" / "2.0h").
  return i18n.formatHours(h);
}

/* ---------- Kommentare ---------- */
function addComment(t, text, dateStr) {
  text = String(text || '').trim();
  if (!text) return;
  if (t._draft) promoteDraft(t); // Kommentar = klare Absicht: Aufgabe jetzt anlegen
  let createdAt = new Date().toISOString();
  if (dateStr && dateStr !== todayStr()) {
    // Im Diary rückwirkend notiert: Kommentar dem gewählten Tag zuordnen
    createdAt = dateStr + 'T' + new Date().toTimeString().slice(0, 8);
  }
  t.comments = t.comments || [];
  const co = { id: uid(), text, createdAt };
  t.comments.push(co);
  afterTaskCreated(t.id, () => window.api.addComment(t.id, co)).catch((e) => console.error('[addComment]', e));
}

function startWork(t) {
  if (t.list !== 'working') {
    t.prevList = t.list; // Herkunft merken für Arbeitsende
    t.list = 'working';
    patchTaskRemote(t.id, { list: t.list, prevList: t.prevList });
  }
  toggleWorkDay(t, todayStr(), true);
}

// Erledigen: Aufgabe wandert in die DONE-Kategorie (Herkunft wird gemerkt)
function completeTask(t) {
  if (t.list !== 'done') { t.prevList = t.list; t.list = 'done'; }
  t.done = true;
  t.completedAt = t.completedAt || new Date().toISOString();
  patchTaskRemote(t.id, { list: t.list, prevList: t.prevList || null, done: true, completedAt: t.completedAt });
}
function reopenTask(t) {
  t.done = false;
  t.completedAt = null;
  t.list = (t.prevList && t.prevList !== 'done') ? t.prevList : 'backlog';
  t.prevList = undefined;
  patchTaskRemote(t.id, { list: t.list, prevList: null, done: false, completedAt: null });
}

/* ---------- In-App-Bestätigungsdialog ---------- */
// Ersetzt window.confirm: das native Fenster klaut unter Wayland den Fokus,
// danach reagieren Felder/Tastatur nicht mehr.
function askConfirm(msg, onYes, yesLabel = 'OK', noLabel) {
  document.querySelector('.confirm-backdrop')?.remove();
  const d = document.createElement('div');
  d.className = 'confirm-backdrop';
  d.innerHTML = `
    <div class="confirm-box">
      <div class="msg"></div>
      <div class="confirm-btns">
        <button class="c-no"></button>
        <button class="c-yes"></button>
      </div>
    </div>
  `;
  d.querySelector('.c-yes').textContent = yesLabel;
  d.querySelector('.c-no').textContent = noLabel || tr('Abbrechen');
  d.querySelector('.msg').textContent = msg;
  document.body.appendChild(d);
  const close = () => d.remove();
  d.querySelector('.c-no').onclick = close;
  d.querySelector('.c-yes').onclick = () => { close(); onYes(); };
  d.addEventListener('mousedown', (e) => { if (e.target === d) close(); });
  d.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Enter') { e.preventDefault(); close(); onYes(); }
  });
  d.querySelector('.c-yes').focus();
}

/* ---------- Unteraufgaben ---------- */
function subBadge(t) {
  const subs = t.subtasks || [];
  if (!subs.length) return '';
  const done = subs.filter((s) => s.done).length;
  return `<span class="sub-badge" title="Unteraufgaben">☐ ${done}/${subs.length}</span>`;
}

function dayTasks(dateStr) {
  return {
    done: data.tasks.filter((t) => t.completedAt && t.completedAt.startsWith(dateStr))
      .sort((a, b) => a.completedAt.localeCompare(b.completedAt)),
    worked: data.tasks.filter((t) => (t.workDays || []).includes(dateStr)),
  };
}

function weekStart(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  const day = (d.getDay() + 6) % 7; // Mo=0 ... So=6
  d.setDate(d.getDate() - day);
  return localDateStr(d);
}

function weekDates(anchor) {
  const mon = new Date(weekStart(anchor) + 'T12:00:00');
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(mon);
    d.setDate(mon.getDate() + i);
    return localDateStr(d);
  });
}

function isoWeek(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  const day = (d.getDay() + 6) % 7; // Mo=0 ... So=6
  d.setDate(d.getDate() - day + 3); // Donnerstag dieser Woche
  const firstThu = new Date(d.getFullYear(), 0, 4);
  const firstDay = (firstThu.getDay() + 6) % 7;
  firstThu.setDate(firstThu.getDate() - firstDay + 3);
  return 1 + Math.round((d - firstThu) / 604800000);
}

/* ---------- Neue Aufgabe ---------- */
function isEmptyTask(t) {
  return !t.title.trim() && !(t.note || '').trim() && !(t.tags || []).length &&
         !t.due && !t.waitingFor && t.priority === 5 && !t.done && !(t.workDays || []).length;
}
function newTask() {
  // Neue Aufgabe dort anlegen, wo man gerade steht (Listenansicht als Default im Dropdown)
  const cur = (view.type === 'list' && LISTS.some((l) => l.id === view.list)) ? view.list : 'inbox';
  const t = addTask('', cur, true); // Entwurf: ohne Titel wird nichts angelegt
  overlay = { id: t.id, isNew: true, sub: null };
  render();
  $('#detail-title')?.focus();
}

// Aufgabe als schwebendes Overlay öffnen (Ansicht dahinter bleibt stehen)
let overlay = null; // { id, isNew, sub }  – sub = ID der gewählten Unteraufgabe oder null (MAIN)
let draftTask = null; // unbenannte Neuanlage: existiert nur lokal, bis ein Titel eingetippt wird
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
  afterTaskCreated(t.id, () => window.api.addSubtask(t.id, s)).catch((e) => console.error('[addSubtask]', e));
  overlay.sub = s.id;
  render();
  $('#sub-title')?.focus();
}
function closeOverlay() {
  if (overlay) {
    const t = getTask(overlay.id);
    if (t && t._draft) {
      if (isEmptyTask(t)) {
        // Alles leer: still verwerfen, nichts anlegen
        discardDraft(t);
        overlay = null;
        render();
        return;
      }
      // Etwas eingetragen, aber kein Titel → nachfragen
      askConfirm(tr('Kein Titel vergeben – Aufgabe verwerfen?'), () => {
        discardDraft(t);
        overlay = null;
        render();
      }, tr('Löschen'), tr('Zurück'));
      return;
    }
    // Aufgabe ohne Titel (auch bei Neuanlage) → nachfragen
    if (t && !String(t.title || '').trim()) {
      askConfirm(tr('Kein Titel vergeben – Aufgabe löschen?'), () => {
        data.tasks = data.tasks.filter((x) => x.id !== t.id);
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
          window.api.deleteSubtask(s.id).catch((e) => console.error('[deleteSubtask]', e));
        }
      }
      if (overlay.isNew && isEmptyTask(t)) {
        data.tasks = data.tasks.filter((x) => x.id !== t.id);
        deleteTaskRemote(t.id);
      }
    }
    overlay = null;
  }
  render();
}

/* ---------- Rendering ---------- */
function render() {
  renderNav();
  const main = $('#main');
  main.classList.toggle('kanban-view', view.type === 'kanban' && overviewMode === 'kanban');
  if (view.type === 'list') renderList(main, view.list);
  else if (view.type === 'diary') renderDiary(main);
  else if (view.type === 'day') renderDay(main, view.date);
  else if (view.type === 'week') renderWeek(main, view.date);
  else if (view.type === 'kanban') renderOverview(main);
  else if (view.type === 'tags') renderTags(main);
  renderOverlay();
}

/* ----- Overlay: schwebendes Aufgaben-Fenster ----- */
// Persistentes Overlay: Gerüst wird einmal gebaut, Wechsel zwischen
// Hauptinhalt und Unteraufgaben tauschen nur den Inhalt (kein Flackern).
let overlayDom = null; // { root, card, titleEl, fieldsEl, railEl, contentEl, builtFor, shownSub }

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
  // Gleiches Fenster schon offen? -> nur synchronisieren (kein Flackern)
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
  root.className = 'overlay-backdrop';
  root.innerHTML = `
    <div class="overlay-card" data-testid="task-overlay">
      <div class="overlay-head">
        <button class="back-btn" id="ov-close" data-testid="overlay-close" title="${tr('Schließen (Esc)')}">✕ ${tr('Schließen')}</button>
        <div class="done-pill" id="f-done-pill" title="${tr('Aufgabe erledigen / wiedereröffnen')}">
          <span class="pill-check">✓</span><span class="pill-label">${tr('Erledigt')}</span>
          <input type="date" id="f-done-date" class="pill-date" title="${tr('Erledigt am (änderbar, zählt fürs Tagebuch)')}" />
        </div>
        <button class="ghost-btn wait-btn" id="f-wait-btn" title="${tr('Wartet auf jemanden – setzt die Aufgabe nach WAITING')}"></button>
        <input type="text" class="wait-input" id="f-wait-input" placeholder="${tr('Wer wartet? (Enter)')}" style="display:none" />
        <span class="spacer"></span>
        <button class="danger-btn" id="ov-del" data-testid="overlay-delete">${tr('Löschen')}</button>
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
      // Erst mit Titel wird die Aufgabe wirklich angelegt; vorher nur lokal
      if (t.title.trim()) promoteDraft(t);
      return;
    }
    queueMutation('task-title:' + t.id, (opts) => patchTaskRemote(t.id, { title: t.title }, opts));
  };
  titleEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#ov-content .editor')?.focus(); } };
  titleEl.title = tr('Klick: Hauptinhalt anzeigen');
  // Klick auf den Haupt-Titel = zurück zum Hauptinhalt (wenn gerade eine Unteraufgabe offen ist)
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
      data.tasks = data.tasks.filter((x) => x.id !== t.id);
      deleteTaskRemote(t.id);
      overlay = null;
      render();
    }, tr('Löschen'));
  };

  // Felder (integriert, volle Breite unter dem Titel)
  const fieldsEl = root.querySelector('#ov-fields');
  fieldsEl.innerHTML = `
    <button class="ghost-btn" id="ov-add-sub">${tr('＋ Unteraufgabe')}</button>
    <label class="field" title="${tr('Mausrad: Liste wechseln')}">${tr('Liste')}
      <select id="f-list" ${t.list === 'done' ? `disabled title="${tr('Zum Wiedereröffnen zuerst "Erledigt" abwählen')}"` : ''}>
        <option value="inbox">INBOX</option>
        <option value="working">WORKING ON</option>
        <option value="backlog">BACKLOG</option>
        <option value="waiting">WAITING</option>
        ${t.list === 'done' ? `<option value="done" selected>${tr('DONE (erledigt)')}</option>` : ''}
      </select>
    </label>
    <label class="field" title="${tr('Mausrad: Priorität ändern')}">${tr('Priorität')}
      <select id="f-prio">
        ${[1,2,3,4,5].map((n) => `<option value="${n}">${n}${n === 1 ? ' ' + tr('(kritisch)') : n === 5 ? ' ' + tr('(niedrig)') : ''}</option>`).join('')}
      </select>
    </label>
    <div class="field tags-field">${tr('Tags')}
      <div class="tag-editor" id="f-tags-editor"></div>
    </div>
    <label class="field" title="${tr('Mausrad: Fälligkeitsdatum ±1 Tag (ohne Datum startet es bei heute)')}">${tr('Fällig')}
      <input type="date" id="f-due" />
    </label>
  `;

  const listSel = fieldsEl.querySelector('#f-list');
  fieldsEl.querySelector('#ov-add-sub').onclick = () => addSubtask(t);
  listSel.value = t.list;
  listSel.onchange = () => {
    const old = t.list;
    t.list = listSel.value;
    if (t.list === 'working' && old !== 'working') t.prevList = old;
    if (t.list !== 'working' && old === 'working') t.prevList = undefined;
    patchTaskRemote(t.id, { list: t.list, prevList: t.prevList || null });
    renderNav();
  };
  const due = fieldsEl.querySelector('#f-due');
  due.value = t.due || '';
  due.onchange = () => { t.due = due.value; patchTaskRemote(t.id, { due: t.due }); };

  const prio = fieldsEl.querySelector('#f-prio');
  prio.value = String(t.priority || 5);
  prio.onchange = () => { t.priority = Number(prio.value); patchTaskRemote(t.id, { priority: t.priority }); render(); };

  // Mausrad auf Liste / Priorität / Fällig: Wert direkt am Feld ändern (wie Stunden im Tagebuch)
  const wheelStep = (el, fn) => el.addEventListener('wheel', (e) => {
    e.preventDefault();
    fn(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  wheelStep(listSel, (dir) => {
    if (listSel.disabled) return;
    const opts = [...listSel.options];
    const i = opts.findIndex((o) => o.value === listSel.value);
    const ni = Math.max(0, Math.min(opts.length - 1, i + dir));
    if (ni !== i) { listSel.value = opts[ni].value; listSel.onchange(); }
  });
  wheelStep(prio, (dir) => {
    const v = Math.max(1, Math.min(5, Number(prio.value) + dir));
    if (String(v) !== prio.value) { prio.value = String(v); prio.onchange(); }
  });
  wheelStep(due, (dir) => {
    // Leer = nichts eingestellt: die erste Radbewegung setzt heute als Default,
    // danach ±1 Tag pro Rasterung
    if (!due.value) { due.value = localDateStr(new Date()); due.onchange(); return; }
    const base = new Date(due.value + 'T12:00:00');
    base.setDate(base.getDate() + dir);
    due.value = localDateStr(base);
    due.onchange();
  });

  buildTagEditor(fieldsEl.querySelector('#f-tags-editor'), t);

  // Erledigt oben rechts: großes Häkchen + Datum des Erledigt-Zeitpunkts (rückdatierbar)
  const donePill = root.querySelector('#f-done-pill');
  const doneDate = root.querySelector('#f-done-date');
  const syncDone = () => {
    donePill.classList.toggle('on', !!t.done);
    doneDate.style.display = t.done ? '' : 'none';
    if (t.completedAt) doneDate.value = t.completedAt.slice(0, 10);
  };
  syncDone();
  doneDate.addEventListener('click', (e) => e.stopPropagation()); // Datum-Klick = kein Toggle

  // „Wartet auf“-Button im Kopf: Klick → Texteingabe → Aufgabe nach WAITING (leer + Enter = zurück)
  const waitBtn = root.querySelector('#f-wait-btn');
  const waitInput = root.querySelector('#f-wait-input');
  const syncWait = () => {
    waitBtn.innerHTML = `${iconSvg('hourglass', 'icon-waiting button-icon')}<span class="wb-label"></span>`;
    waitBtn.querySelector('.wb-label').textContent = t.waitingFor
      ? tr('Wartet auf: {name}', { name: t.waitingFor })
      : tr('Wartet auf');
    waitBtn.classList.toggle('on', !!t.waitingFor);
  };
  syncWait();
  waitBtn.onclick = () => {
    waitBtn.style.display = 'none';
    waitInput.style.display = '';
    waitInput.value = t.waitingFor || '';
    waitInput.focus();
    waitInput.select();
  };
  const closeWaitInput = () => { waitInput.style.display = 'none'; waitBtn.style.display = ''; syncWait(); };
  waitInput.onkeydown = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeWaitInput(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = waitInput.value.trim();
    t.waitingFor = v;
    if (v) {
      if (t.list !== 'waiting') { t.prevList = t.list; t.list = 'waiting'; }
    } else if (t.list === 'waiting') {
      // Leerer Eintrag = warten beendet → zurück in die vorige Liste
      t.list = t.prevList || 'backlog';
      t.prevList = undefined;
    }
    patchTaskRemote(t.id, { waitingFor: t.waitingFor, list: t.list, prevList: t.prevList || null });
    listSel.value = t.list;
    closeWaitInput();
    renderNav();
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

  // Kommentare – außerhalb des schwenkbaren Inhalts, immer sichtbar
  buildComments(root.querySelector('#ov-comments'), t);

  // Trac-Verlauf – standardmäßig eingeklappt, lädt bei Aufklappen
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
  };

  if (overlay && overlay.isNew) titleEl.focus();
}

// Unteraufgaben in der Leiste per Maus umsortieren (manuell, robust unter Wayland/X11)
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
        suppressNextClick = true;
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
      suppressNextClick = false; // Flag nicht auf den nächsten Klick durchschleppen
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
          afterTaskCreated(t.id, () => window.api.reorderSubtasks(t.id, t.subtasks.map((x) => x.id)))
            .catch((e) => console.error('[reorderSubtasks]', e));
        }
      }
      render();
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

// Tag-Editor im Overlay: Chips + Vorschlags-Dropdown (eine Quelle: allTagCounts)
function buildTagEditor(wrap, t) {
  const renderChips = () => {
    wrap.innerHTML = '';
    // Einzeilig: Chips + Eingabe in scrollbarer Zeile, Dropdown außerhalb (damit nicht abgeschnitten)
    const box = document.createElement('div');
    box.className = 'tag-chips';
    for (const g of t.tags || []) {
      const chip = document.createElement('span');
      chip.className = 'tag-chip';
      chip.textContent = g;
      const x = document.createElement('button');
      x.className = 'chip-x';
      x.textContent = '✕';
      x.title = tr('Tag entfernen');
      x.onclick = (e) => {
        e.stopPropagation();
        t.tags = (t.tags || []).filter((z) => z !== g);
        if (!t.tags.length) delete t.tags;
        patchTaskRemote(t.id, { tags: t.tags || [] });
        renderChips();
      };
      chip.appendChild(x);
      box.appendChild(chip);
    }
    const input = document.createElement('input');
    input.className = 'tag-input';
    input.placeholder = (t.tags || []).length ? '' : 'tag1, tag2';
    box.appendChild(input);
    wrap.appendChild(box);
    const toEnd = () => { box.scrollLeft = box.scrollWidth; };

    // Dropdown mit Vorschlägen (außerhalb der Scroll-Box)
    const dd = document.createElement('div');
    dd.className = 'tag-dd';
    dd.style.display = 'none';
    wrap.appendChild(dd);
    let open = false, items = [], sel = -1;
    const closeDD = () => { open = false; dd.style.display = 'none'; };
    const paint = () => {
      [...dd.children].forEach((el, i) => el.classList.toggle('sel', i === sel));
    };
    const openDD = () => {
      const q = input.value.trim();
      const ql = q.toLowerCase();
      items = allTagCounts().filter((c) =>
        !(t.tags || []).some((g) => g.toLowerCase() === c.tag.toLowerCase()) &&
        c.tag.toLowerCase().includes(ql));
      // Beginnt ein vorhandener Tag mit der Eingabe? Dann nichts als „neu“ anbieten
      const prefixExists = allTagCounts().some((c) => c.tag.toLowerCase().startsWith(ql));
      const showNew = q && !prefixExists;
      dd.innerHTML = '';
      if (!items.length && !showNew) { closeDD(); return; }
      for (const c of items) {
        const row = document.createElement('div');
        row.className = 'tag-dd-item';
        row.innerHTML = `<span></span><span class="c">${c.count}×</span>`;
        row.querySelector('span').textContent = c.tag;
        row.onmousedown = (e) => { e.preventDefault(); accept(c.tag); };
        dd.appendChild(row);
      }
      if (showNew) {
        const neu = document.createElement('div');
        neu.className = 'tag-dd-item new';
        neu.textContent = `+ „${q}“ neu anlegen`;
        neu.onmousedown = (e) => { e.preventDefault(); accept(q); };
        dd.appendChild(neu);
        if (!items.length) { items = [{ tag: q }]; }
      }
      if (dd.children.length) {
        dd.style.display = '';
        open = true;
        sel = 0;
        paint();
      } else closeDD();
    };
    const accept = (raw) => {
      let tag = String(raw || '').trim();
      if (!tag) return;
      // Kanonisieren: gibt es den Tag schon (case-insensitive), dessen Schreibweise verwenden
      const canon = allTagCounts().find((c) => c.tag.toLowerCase() === tag.toLowerCase());
      if (canon) tag = canon.tag;
      registerTags([tag]);
      t.tags = t.tags || [];
      // Case-insensitive Dedupe: vorhandene Schreibweise behalten
      const existing = t.tags.find((z) => z.toLowerCase() === tag.toLowerCase());
      if (!existing) t.tags.push(tag);
      patchTaskRemote(t.id, { tags: t.tags || [] });
      input.value = '';
      renderChips();
      wrap.querySelector('.tag-input')?.focus();
    };
    input.oninput = () => { openDD(); toEnd(); };
    input.onfocus = () => { openDD(); toEnd(); };
    input.onkeydown = (e) => {
      if (e.key === ',') { e.preventDefault(); accept(input.value); closeDD(); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        const v = input.value.trim();
        if (open && sel >= 0 && items[sel]) accept(items[sel].tag);
        else if (v) {
          // Keine Versehentlich-Doubletten: Text, der Präfix eines vorhandenen Tags ist, wird nicht neu angelegt
          const isPrefix = allTagCounts().some((c) =>
            c.tag.toLowerCase().startsWith(v.toLowerCase()) && c.tag.toLowerCase() !== v.toLowerCase());
          if (!isPrefix) accept(v);
        }
        closeDD();
      }
      else if (e.key === 'Tab') {
        if (open && sel >= 0 && items[sel]) { e.preventDefault(); accept(items[sel].tag); }
        closeDD();
      }
      else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(-1, sel - 1); paint(); }
      else if (e.key === 'Escape') { closeDD(); input.blur(); }
      else if (e.key === 'Backspace' && !input.value) {
        if ((t.tags || []).length) {
          t.tags.pop();
          if (!t.tags.length) delete t.tags;
          patchTaskRemote(t.id, { tags: t.tags || [] });
          renderChips();
        }
      }
    };
    input.onblur = () => setTimeout(() => { if (input.value.trim()) accept(input.value); closeDD(); }, 120);
    wrap.onmousedown = (e) => {
      if (!e.target.closest('.chip-x') && !e.target.closest('.tag-dd')) setTimeout(() => input.focus(), 0);
    };
    toEnd();
  };
  renderChips();
}

// Synchronisieren ohne Fenster-Neubau: Titel, Leiste, Inhalt
function syncOverlay(t, forceContent) {
  if (!overlayDom || !document.contains(overlayDom.root)) return;
  const subs = t.subtasks || [];

  // Titel nur aktualisieren, wenn er nicht gerade bearbeitet wird
  if (document.activeElement !== overlayDom.titleEl && overlayDom.titleEl.value !== t.title) {
    overlayDom.titleEl.value = t.title;
  }
  overlayDom.card.classList.toggle('sub-open', !!overlay.sub);

  // Erledigt-Status (Häkchen + Datum) mithalten
  overlayDom.syncDone && overlayDom.syncDone();

  // Leiste (klein – wird bei jedem Sync neu gezeichnet, ohne Fokusverlust)
  const rail = overlayDom.railEl;
  rail.style.display = subs.length ? '' : 'none';
  rail.innerHTML = '';
  if (subs.length) {
    // „Übersicht“ = zurück zur Hauptaufgabe (oben, mit Trennstrich darunter)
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
        afterTaskCreated(t.id, () => window.api.patchSubtask(s.id, { done: s.done }))
          .catch((e) => console.error('[patchSubtask]', e));
        render();
      };
      item.querySelector('.rx').onclick = (e) => {
        e.stopPropagation();
        t.subtasks = (t.subtasks || []).filter((x) => x.id !== s.id);
        if (overlay.sub === s.id) overlay.sub = null;
        cancelMutation('sub-title:' + s.id);
        cancelMutation('sub-note:' + s.id);
        window.api.deleteSubtask(s.id).catch((e) => console.error('[deleteSubtask]', e));
        render();
      };
      item.onclick = () => {
        if (suppressNextClick) { suppressNextClick = false; return; }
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

  // Inhalt nur tauschen, wenn die Auswahl gewechselt hat
  const wantedSub = overlay.sub || null;
  if (forceContent || overlayDom.shownSub !== wantedSub) {
    overlayDom.shownSub = wantedSub;
    buildContent(t, subs.find((s) => s.id === wantedSub) || null);
  }
}

// Inhalt rechts (schwenkbar): Hauptbeschreibung oder Unteraufgabe.
// Kommentare leben außerhalb (immer sichtbar am Fensterrand unten).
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
        afterTaskCreated(t.id, () => window.api.patchSubtask(s.id, { title: s.title }, opts))
      );
      // Rail-Zeile live mitführen (ohne Re-Render, damit Fokus/Markierung bleibt)
      const railT = document.querySelector(`.rail-item[data-sub="${s.id}"] .t`);
      if (railT) railT.textContent = s.title || tr('(ohne Titel)');
    };
    title.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!title.value.trim()) {
          // Leere Zeile + Enter = fertig: zurück zum Hauptinhalt
          t.subtasks = (t.subtasks || []).filter((x) => x.id !== s.id);
          overlay.sub = null;
          cancelMutation('sub-title:' + s.id);
          cancelMutation('sub-note:' + s.id);
          window.api.deleteSubtask(s.id).catch((e) => console.error('[deleteSubtask]', e));
          render();
          return;
        }
        c.querySelector('.editor')?.focus();
      }
    };
    buildEditor(c.querySelector('#editor-wrap'), () => s.note, (html) => {
      s.note = html;
      queueMutation('sub-note:' + s.id, (opts) =>
        afterTaskCreated(t.id, () => window.api.patchSubtask(s.id, { note: s.note }, opts))
      );
    });
    return;
  }

  // Hauptinhalt
  c.innerHTML = `
    <div id="editor-wrap"></div>
    <div class="editor-hint">Bilder einfügen: Strg+V (Screenshot kopieren) oder Datei hierher ziehen</div>
  `;
  buildEditor(c.querySelector('#editor-wrap'), () => t.note, (html) => {
    t.note = html;
    queueMutation('task-note:' + t.id, (opts) => patchTaskRemote(t.id, { note: t.note }, opts));
  });
  // „angelegt am“ rechts in der Editor-Toolbar neben den Bild-Buttons
  c.querySelector('#editor-wrap .toolbar')?.insertAdjacentHTML('beforeend',
    `<span class="created-at" title="${tr('Angelegt am')}">${tr('angelegt: {time}', { time: fmtTime(t.createdAt) })}</span>`);
}

// Kommentare: eigener Bereich unter dem Inhalt – von der Auswahl unabhängig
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
      const del = document.createElement('button');
      del.className = 'mini-x';
      del.title = tr('Kommentar löschen');
      del.textContent = '✕';
      del.onclick = () => {
        t.comments = (t.comments || []).filter((x) => x.id !== co.id);
        window.api.deleteComment(co.id).catch((e) => console.error('[deleteComment]', e));
        renderComments();
      };
      item.append(txt, stamp, del);
      list.appendChild(item);
    }
  };
  renderComments();
  c.querySelector('#c-add').onclick = () => { addComment(t, c.querySelector('#c-input').value); c.querySelector('#c-input').value = ''; renderComments(); };
  c.querySelector('#c-input').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); c.querySelector('#c-add').click(); } };
  c.querySelector('#c-toggle').onclick = () => c.classList.toggle('collapsed');
}

/* ---------- Task-History (Trac-Stil) ---------- */
function htmlToReadableText(html) {
  return String(html || '')
    .replace(/<(br|\/p|\/div|\/li|\/h2)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<img[^>]*>/gi, '[Bild]')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildTextDiffEl(oldStr, newStr) {
  const wrap = document.createElement('div');
  wrap.className = 'h-diff';
  const a = htmlToReadableText(oldStr).split(/(\s+)/);
  const b = htmlToReadableText(newStr).split(/(\s+)/);
  // Kompakter LCS-Diff (mit Fallback bei sehr langen Texten)
  if (a.length * b.length > 60000) {
    const del = document.createElement('div');
    del.className = 'h-diff-block del';
    del.textContent = '− ' + a.join('');
    const ins = document.createElement('div');
    ins.className = 'h-diff-block ins';
    ins.textContent = '+ ' + b.join('');
    wrap.append(del, ins);
    return wrap;
  }
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  let i = 0, j = 0;
  const appendPart = (cls, txt) => {
    if (!txt) return;
    const span = document.createElement(cls ? (cls === 'del' ? 'del' : 'ins') : 'span');
    if (cls) span.className = 'h-' + cls;
    span.textContent = txt;
    wrap.appendChild(span);
  };
  while (i < m && j < n) {
    if (a[i] === b[j]) { appendPart('', a[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { appendPart('del', a[i]); i++; }
    else { appendPart('ins', b[j]); j++; }
  }
  while (i < m) appendPart('del', a[i++]);
  while (j < n) appendPart('ins', b[j++]);
  return wrap;
}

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
      const { history } = await window.api.getTaskHistory(t.id);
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
              await window.api.restoreTask(t.id, entry.rev);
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
    await window.api.restoreTask(t.id, entry.rev);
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
    const { deleted } = await window.api.listTrash();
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
        await window.api.restoreTask(item.taskId, item.rev);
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

let navFadeObserver = null;

function renderNav() {
  const nav = $('#nav');
  nav.innerHTML = '';

  const navTop = document.createElement('div');
  navTop.className = 'nav-top';
  nav.appendChild(navTop);
  const navScroll = document.createElement('div');
  navScroll.className = 'nav-scroll';
  const navBottom = document.createElement('div');
  navBottom.className = 'nav-bottom';

  const addItem = (l, parent = navTop) => {
    const el = document.createElement('div');
    const isActive = (view.type === 'list' && view.list === l.id) ||
                     (view.type === 'kanban' && l.id === 'kanban');
    el.className = 'nav-item' + (isActive ? ' active' : '');
    let count = '';
    if (l.id === 'kanban') {
      const open = tasksIn('inbox').length + tasksIn('working').length +
                   tasksIn('backlog').length + tasksIn('waiting').length;
      count = `<span class="count">${open}</span>`;
    } else {
      count = `<span class="count">${tasksIn(l.id).length}</span>`;
    }
    el.innerHTML = `<span class="icon">${iconSvg(l.icon, `icon-${l.color} nav-icon`)}</span>${l.name}${count}`;
    el.dataset.list = l.id;
    el.dataset.nav = l.id;
    el.dataset.testid = 'nav-' + l.id;
    el.id = 'nav-' + l.id;
    el.onclick = () => {
      if (l.id === 'kanban') { view = { type: 'kanban' }; filterTags = []; filterLists = []; listSearch = ''; filterPanelOpen = false; filterTagQuery = ''; }
      else { view = { type: 'list', list: l.id }; filterTags = []; filterLists = []; listSearch = ''; filterPanelOpen = false; filterTagQuery = ''; }
      render();
    };
    if (l.id !== 'kanban') {
      el.classList.add('drop-target'); // Drop-Ziel für manuelles Drag&Drop
    }
    parent.appendChild(el);
  };

  // Oben: INBOX, WORKING ON
  addItem(LISTS.find((l) => l.id === 'inbox'));
  addItem(LISTS.find((l) => l.id === 'working'));

  // Trennlinie, dann Überschrift „Tagebuch“ mit Strich, darunter der scrollbare Tagesbereich
  const topSep = document.createElement('div');
  topSep.className = 'nav-top-sep';
  nav.appendChild(topSep);
  const diaryHeadRow = document.createElement('div');
  diaryHeadRow.className = 'nav-diary-head-row';
  const diaryHead = document.createElement('div');
  diaryHead.className = 'nav-diary-head';
  diaryHead.textContent = tr('Tagebuch');
  diaryHead.title = tr('Tagebuch-Übersicht öffnen');
  diaryHead.onclick = () => { view = { type: 'diary' }; render(); };
  const weekBtn = document.createElement('button');
  weekBtn.type = 'button';
  weekBtn.className = 'nav-week-btn' + (view.type === 'week' ? ' active' : '');
  weekBtn.innerHTML = `${iconSvg('calendar-days', 'icon-diary-nav button-icon')}${tr('Woche')}`;
  weekBtn.title = tr('Wochenansicht öffnen');
  weekBtn.onclick = (e) => { e.stopPropagation(); view = { type: 'week', date: todayStr() }; render(); };
  diaryHeadRow.append(diaryHead, weekBtn);
  nav.appendChild(diaryHeadRow);
  nav.appendChild(navScroll);
  // i = -1 -> auch der nächste Tag (Vorausplanung)
  const WEEK_TINTS = ['#f0abfc', '#67e8f9', '#86efac', '#fcd34d'];
  let weekGroup = null;
  let weekGroupIndex = 0;
  let lastWeek = null;
  // i = -1 -> auch der nächste Tag (Vorausplanung); großzügig rendern,
  // sichtbar ist so viel, wie in die Höhe passt (wächst mit dem Fenster)
  for (let i = -1; i < 59; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const dateStr = localDateStr(d);
    const week = isoWeek(dateStr);
    if (week !== lastWeek) {
      weekGroup = document.createElement('div');
      weekGroup.className = 'nav-week';
      weekGroup.style.setProperty('--wk', WEEK_TINTS[weekGroupIndex % WEEK_TINTS.length]);
      const kwLabel = document.createElement('div');
      kwLabel.className = 'nav-week-kw';
      kwLabel.textContent = tr('KW {week}', { week });
      weekGroup.appendChild(kwLabel);
      navScroll.appendChild(weekGroup);
      weekGroupIndex++;
      lastWeek = week;
    }
    const { done, worked } = dayTasks(dateStr);
    const touched = new Set([...done, ...worked]);
    const hours = dayHours(dateStr);
    const extraCount = ((data.days[dateStr] || {}).extras || []).length;
    const count = touched.size + extraCount;
    const empty = hours === 0 && count === 0;
    const sub = document.createElement('div');
    sub.className = 'nav-sub nav-day' + (i === 0 ? ' today' : '') + (view.type === 'day' && view.date === dateStr ? ' active' : '');
    const wd = i18n.formatWeekdayShort(d).replace('.', '').toUpperCase();
    const ddmm = i18n.formatDateShort(localDateStr(d));
    const stat = empty ? '—' : `<span class="n-hrs">${iconSvg('clock', 'icon-nav-clock')}${fmtHours(hours).replace(/h$/, ' h')}</span> · <span class="n-cnt">${count}</span>`;
    sub.innerHTML = `<span class="d-wd">${wd}</span>` +
      `<span class="d-date">${ddmm}</span>` +
      `<span class="n${empty ? ' zero' : ''}" title="Gebuchte Stunden / erledigte oder bearbeitete Aufgaben & Sonstiges">${stat}</span>`;
    if (i === 0) sub.title = tr('Heute');
    sub.onclick = () => { view = { type: 'day', date: dateStr }; render(); };
    weekGroup.appendChild(sub);
  }
  const allDays = document.createElement('div');
  allDays.className = 'nav-sub nav-alldays';
  allDays.textContent = tr('alle Tage …');
  allDays.onclick = () => { view = { type: 'diary' }; render(); };
  nav.appendChild(allDays);

  const updateDayFade = () => {
    const overflow = navScroll.scrollHeight > navScroll.clientHeight + 1;
    const atBottom = navScroll.scrollTop + navScroll.clientHeight >= navScroll.scrollHeight - 2;
    navScroll.classList.toggle('fade', overflow && !atBottom);
  };
  navScroll.addEventListener('scroll', updateDayFade, { passive: true });
  if (navFadeObserver) navFadeObserver.disconnect();
  navFadeObserver = new ResizeObserver(updateDayFade);
  navFadeObserver.observe(navScroll);
  requestAnimationFrame(updateDayFade);

  // Unten (über dem Theme-Button), umgedrehte Reihenfolge: OVERVIEW zuerst, DONE direkt über dem Theme-Button
  nav.appendChild(navBottom);
  addItem(LISTS.find((l) => l.id === 'kanban'), navBottom);
  addItem(LISTS.find((l) => l.id === 'backlog'), navBottom);
  addItem(LISTS.find((l) => l.id === 'waiting'), navBottom);
  addItem(LISTS.find((l) => l.id === 'done'), navBottom);

  // Tag-Verwaltung (unter DONE)
  const tagsItem = document.createElement('div');
  tagsItem.className = 'nav-item' + (view.type === 'tags' ? ' active' : '');
  tagsItem.dataset.nav = 'tags';
  tagsItem.dataset.testid = 'nav-tags';
  tagsItem.id = 'nav-tags';
  tagsItem.innerHTML = `<span class="icon">${iconSvg('tag', 'icon-tags nav-icon')}</span>TAGS<span class="count">${allTagCounts().length}</span>`;
  tagsItem.onclick = () => { view = { type: 'tags' }; render(); };
  navBottom.appendChild(tagsItem);
}

/* Sortierung: Priorität (kritisch = P1 zuerst), dann Alter */
function byPriority(a, b) {
  return (a.priority || 5) - (b.priority || 5) || a.createdAt.localeCompare(b.createdAt);
}

/* ----- Manuelles Drag&Drop (mausbasiert, robust unter Wayland/X11) ----- */
let dragState = null;
let suppressNextClick = false;

function makeDraggable(el, t) {
  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.check, .del, .work-btn, button, input, select, a')) return;
    suppressNextClick = false;
    dragState = { id: t.id, startX: e.clientX, startY: e.clientY, active: false, ghost: null };
    document.addEventListener('mousemove', onDragMove);
    document.addEventListener('mouseup', onDragEnd);
  });
}

function onDragMove(e) {
  const d = dragState;
  if (!d) return;
  if (!d.active) {
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
    d.active = true;
    suppressNextClick = true;
    const t = getTask(d.id);
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.textContent = (t ? t.title : '');
    document.body.appendChild(ghost);
    d.ghost = ghost;
    window.getSelection()?.removeAllRanges();
  }
  d.ghost.style.left = (e.clientX + 14) + 'px';
  d.ghost.style.top = (e.clientY + 10) + 'px';
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.drop-target');
  for (const x of document.querySelectorAll('.drop-target.drag-over')) x.classList.remove('drag-over');
  if (target && target.dataset.list && target.dataset.list !== 'diary') target.classList.add('drag-over');
  e.preventDefault();
}

function onDragEnd(e) {
  document.removeEventListener('mousemove', onDragMove);
  document.removeEventListener('mouseup', onDragEnd);
  const d = dragState;
  dragState = null;
  if (!d) return;
  if (!d.active) return; // normaler Klick
  d.ghost?.remove();
  for (const x of document.querySelectorAll('.drop-target.drag-over')) x.classList.remove('drag-over');
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.drop-target');
  const listId = target?.dataset.list;
  const t = getTask(d.id);
  if (!t || !listId || listId === 'diary' || listId === 'kanban') return;
  if (listId === 'done') {
    if (!t.done) completeTask(t);
  } else if (listId === 'working') {
    if (t.list !== 'working') startWork(t);
  } else if (t.list !== listId) {
    if (t.list === 'working') t.prevList = undefined;
    if (t.done) { t.done = false; t.completedAt = null; }
    t.list = listId;
    patchTaskRemote(t.id, { list: t.list, prevList: t.prevList || null, done: !!t.done, completedAt: t.completedAt || null });
  }
  render();
}

/* ----- Sortierung (pro Ansicht, in localStorage gespeichert) ----- */
const SORT_STORE_KEY = 'mytodos.sort.v1';
const deCollator = {
  compare: (a, b) => String(a).localeCompare(String(b), i18n.getLocale(), { sensitivity: 'base', numeric: true }),
};

function subRatio(t) {
  const subs = t.subtasks || [];
  if (!subs.length) return 0;
  return subs.filter((s) => s.done).length / subs.length;
}

const SORT_FIELDS = {
  priority: {
    label: 'Priorität', dirs: ['hoch → niedrig', 'niedrig → hoch'],
    cmp: (a, b) => (a.priority || 5) - (b.priority || 5),
    empty: (t) => !t.priority,
  },
  due: {
    label: 'Fälligkeit', dirs: ['früheste zuerst', 'späteste zuerst'],
    cmp: (a, b) => (a.due || '').localeCompare(b.due || ''),
    empty: (t) => !t.due,
  },
  created: {
    label: 'Erstellt', dirs: ['neueste zuerst', 'älteste zuerst'],
    cmp: (a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''),
    empty: () => false,
  },
  completed: {
    label: 'Erledigt', dirs: ['neueste zuerst', 'älteste zuerst'],
    cmp: (a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''),
    empty: (t) => !t.completedAt,
  },
  title: {
    label: 'Titel', dirs: ['A–Z', 'Z–A'],
    cmp: (a, b) => deCollator.compare(a.title || '', b.title || ''),
    empty: () => false,
  },
  waiting: {
    label: 'Wartet auf', dirs: ['A–Z', 'Z–A'],
    cmp: (a, b) => deCollator.compare(a.waitingFor || '', b.waitingFor || ''),
    empty: (t) => !t.waitingFor,
  },
  progress: {
    label: 'Fortschritt', dirs: ['am weitesten', 'am wenigsten'],
    cmp: (a, b) => subRatio(b) - subRatio(a),
    empty: (t) => !(t.subtasks || []).length,
  },
  list: {
    label: 'Kategorie', dirs: ['INBOX → WAITING', 'WAITING → INBOX'],
    // Reihenfolge wie im Board: INBOX, WORKING ON, BACKLOG, WAITING; Gleichstand über Titel
    cmp: (a, b) => (KANBAN_COLS.indexOf(a.list) - KANBAN_COLS.indexOf(b.list)) ||
      deCollator.compare(a.title || '', b.title || ''),
    empty: () => false,
  },
};

let sortState = {};
try { sortState = JSON.parse(localStorage.getItem(SORT_STORE_KEY)) || {}; } catch (e) { sortState = {}; }

function getSort(viewKey) {
  const def = viewKey === 'done' ? 'completed' : 'priority';
  const s = sortState[viewKey];
  const field = s && SORT_FIELDS[s.field] ? s.field : def;
  return { field, dir: s && s.dir ? 1 : 0 };
}

function setSort(viewKey, field, dir) {
  sortState[viewKey] = { field, dir: dir ? 1 : 0 };
  try { localStorage.setItem(SORT_STORE_KEY, JSON.stringify(sortState)); } catch (e) { /* Speicher voll/blockiert */ }
}

// Leere Werte immer ans Ende; Gleichstand stabil über createdAt + id
function sortTasks(tasks, viewKey) {
  const cfg = getSort(viewKey);
  const f = SORT_FIELDS[cfg.field] || SORT_FIELDS.priority;
  const sign = cfg.dir ? -1 : 1;
  return tasks.slice().sort((a, b) => {
    const ea = f.empty(a), eb = f.empty(b);
    if (ea !== eb) return ea ? 1 : -1;
    const r = f.cmp(a, b) * sign;
    if (r) return r;
    return (b.createdAt || '').localeCompare(a.createdAt || '') || String(a.id || '').localeCompare(String(b.id || ''));
  });
}

const SORT_INLINE_DEFAULT = ['priority', 'due', 'created', 'title'];
const SORT_INLINE_DONE = ['completed', 'priority', 'title', 'created'];
const SORT_INLINE_OVERVIEW = ['list', 'priority', 'due', 'created', 'title'];
const SORT_MORE = ['waiting', 'progress'];

function buildSortPills(container, viewKey, onChange) {
  if (!container) return;
  container.innerHTML = '';
  const cfg = getSort(viewKey);
  const inline = viewKey === 'done' ? SORT_INLINE_DONE
    : viewKey === 'overview' ? SORT_INLINE_OVERVIEW
    : SORT_INLINE_DEFAULT;

  for (const key of inline) {
    const def = SORT_FIELDS[key];
    const active = cfg.field === key;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pill' + (active ? ' active' : '');
    b.setAttribute('aria-pressed', String(active));
    b.innerHTML = `${tr(def.label)}${active ? ` <span class="pill-dir">${cfg.dir ? '↑' : '↓'}</span>` : ''}`;
    b.title = active
      ? tr('{label}: {dir} – Klick kehrt die Richtung um', { label: tr(def.label), dir: tr(def.dirs[cfg.dir]) })
      : tr('Nach {label} sortieren ({dir})', { label: tr(def.label), dir: tr(def.dirs[0]) });
    b.onclick = () => {
      if (active) onChange(key, cfg.dir ? 0 : 1);
      else onChange(key, 0);
    };
    container.appendChild(b);
  }

  // Rest hinter „Mehr ▾“
  const moreActive = SORT_MORE.includes(cfg.field);
  const wrap = document.createElement('div');
  wrap.className = 'pill-more';
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'pill' + (moreActive ? ' active' : '');
  more.setAttribute('aria-pressed', String(moreActive));
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  more.innerHTML = moreActive
    ? `${tr(SORT_FIELDS[cfg.field].label)} <span class="pill-dir">${cfg.dir ? '↑' : '↓'}</span>`
    : `${tr('Mehr')} <span class="pill-caret">▾</span>`;
  const menu = document.createElement('div');
  menu.className = 'pill-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  for (const key of SORT_MORE) {
    const def = SORT_FIELDS[key];
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', String(cfg.field === key));
    item.innerHTML = `<span class="check">${cfg.field === key ? '✓' : ''}</span><span>${tr(def.label)}</span>`;
    item.onclick = () => { menu.hidden = true; more.setAttribute('aria-expanded', 'false'); onChange(key, 0); };
    menu.appendChild(item);
  }
  more.onclick = () => {
    const open = menu.hidden;
    menu.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
  };
  wrap.append(more, menu);
  container.appendChild(wrap);
}

/* ----- Listenansicht ----- */
function prioClass(p) {
  // Gespiegelte Skala: P1–2 = kritisch/hoch, P3 = mittel, P4–5 = niedrig
  if (p <= 2) return 'p-high';
  if (p === 3) return 'p-medium';
  if (p >= 4) return 'p-low';
  return '';
}

let listSearch = ''; // Textfilter für Listenansichten (case-insensitiv)
let filterLists = []; // Kategorie-Filter (nur OVERVIEW): ausgewählte Listen-IDs

function matchesSearch(t, q) {
  const noteText = (t.note || '').replace(/<[^>]*>/g, ' ').toLowerCase();
  return (t.title || '').toLowerCase().includes(q) ||
    (t.tags || []).some((g) => g.toLowerCase().includes(q)) ||
    (t.waitingFor || '').toLowerCase().includes(q) ||
    noteText.includes(q);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* Tag-Filter: aktive Chips bleiben sichtbar, alle Tags im Popover (mit Suche + Zähler).
   Mit listCounts (OVERVIEW) kommt zusätzlich ein Kategorie-Abschnitt hinzu. */
function renderTagFilter(main, tagCounts, listCounts = null) {
  const btn = main.querySelector('#filter-btn');
  const pop = main.querySelector('#filter-pop');
  const listEl = main.querySelector('#filter-list');
  const foot = main.querySelector('#filter-foot');
  const inp = main.querySelector('#filter-search');
  const activeEl = main.querySelector('#active-filters');
  if (!btn || !pop) return;

  const n = filterTags.length + (listCounts ? filterLists.length : 0);
  btn.innerHTML = `${iconSvg('filter', 'icon-filter button-icon')}${tr('Filter')}${n ? ` <span class="filter-count">${n}</span>` : ' <span class="filter-caret">▾</span>'}`;
  btn.classList.toggle('has-filters', n > 0);
  btn.setAttribute('aria-expanded', String(filterPanelOpen));
  btn.setAttribute('aria-label', n ? tr('Filter, {n} aktiv', { n }) : tr('Nach Tags filtern'));
  pop.hidden = !filterPanelOpen;

  const tags = [...tagCounts.keys()].sort((a, b) => (tagCounts.get(b) - tagCounts.get(a)) || a.localeCompare(b, 'de'));
  let rowsHtml = '';
  if (listCounts) {
    rowsHtml += `<div class="filter-section">${tr('Kategorien')}</div>`;
    rowsHtml += KANBAN_COLS.map((id) => {
      const meta = LISTS.find((l) => l.id === id);
      const on = filterLists.includes(id);
      return `<button type="button" class="filter-row" role="option" data-list="${id}" data-name="${meta.name.toLowerCase()}" aria-checked="${on}">` +
        `<span class="filter-check">${on ? '✓' : ''}</span>` +
        `<span class="filter-name"><span class="filter-cat-icon">${iconSvg(meta.icon, `icon-${meta.color}`)}</span>${meta.name}</span>` +
        `<span class="filter-num">${listCounts.get(id) || 0}</span></button>`;
    }).join('');
    rowsHtml += `<div class="filter-section">${tr('Tags')}</div>`;
  }
  if (tags.length) {
    rowsHtml += tags.map((tag) => {
      const on = filterTags.includes(tag);
      return `<button type="button" class="filter-row" role="option" data-tag="${escapeHtml(tag)}" aria-checked="${on}">` +
        `<span class="filter-check">${on ? '✓' : ''}</span>` +
        `<span class="filter-name">${escapeHtml(tag)}</span>` +
        `<span class="filter-num">${tagCounts.get(tag)}</span></button>`;
    }).join('');
  }
  if (rowsHtml) {
    listEl.innerHTML = rowsHtml;
  } else {
    listEl.innerHTML = `<div class="filter-none">${tr('Keine Tags in dieser Liste.')}</div>`;
  }

  const applyQuery = () => {
    const query = filterTagQuery.trim().toLowerCase();
    for (const row of listEl.querySelectorAll('.filter-row')) {
      const key = row.dataset.tag || row.dataset.name || '';
      row.hidden = !!(query && !key.includes(query));
    }
  };
  inp.value = filterTagQuery;
  inp.oninput = () => { filterTagQuery = inp.value; applyQuery(); };
  inp.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      filterPanelOpen = false;
      pop.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      btn.focus();
    }
  };
  applyQuery();

  for (const row of listEl.querySelectorAll('.filter-row')) {
    row.onclick = () => {
      if (row.dataset.list) {
        // Kategorie-Filter (OVERVIEW)
        const id = row.dataset.list;
        filterLists = filterLists.includes(id) ? filterLists.filter((x) => x !== id) : [...filterLists, id];
      } else {
        const tag = row.dataset.tag;
        filterTags = filterTags.includes(tag) ? filterTags.filter((x) => x !== tag) : [...filterTags, tag];
      }
      refocusFilterSearch = true;
      render();
    };
  }

  foot.innerHTML = `<span class="filter-foot-count">${n ? tr('{n} aktiv', { n }) : tr('keine Auswahl')}</span>`;
  if (n) {
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'link-btn';
    clr.textContent = tr('Alle löschen');
    clr.onclick = () => { filterTags = []; filterLists = []; refocusFilterSearch = true; render(); };
    foot.appendChild(clr);
  }

  // Aktive Filter immer sichtbar – auch wenn das Popover zu ist
  activeEl.innerHTML = '';
  if (listCounts) {
    for (const id of filterLists) {
      const meta = LISTS.find((l) => l.id === id);
      if (!meta) continue;
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'pill active filter-pill';
      c.setAttribute('aria-label', tr('Filter {name} entfernen', { name: meta.name }));
      c.innerHTML = `<span class="filter-cat-icon">${iconSvg(meta.icon, `icon-${meta.color}`)}</span><span class="x" aria-hidden="true">×</span>`;
      c.querySelector('span:not(.x)').textContent = meta.name;
      c.onclick = () => { filterLists = filterLists.filter((x) => x !== id); render(); };
      activeEl.appendChild(c);
    }
  }
  for (const tag of filterTags) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'pill active filter-pill';
    c.setAttribute('aria-label', tr('Filter {tag} entfernen', { tag }));
    c.innerHTML = '<span></span><span class="x" aria-hidden="true">×</span>';
    c.firstElementChild.textContent = tag;
    c.onclick = () => { filterTags = filterTags.filter((x) => x !== tag); render(); };
    activeEl.appendChild(c);
  }

  btn.onclick = () => {
    filterPanelOpen = !filterPanelOpen;
    if (filterPanelOpen) filterTagQuery = '';
    pop.hidden = !filterPanelOpen;
    btn.setAttribute('aria-expanded', String(filterPanelOpen));
    if (filterPanelOpen) {
      inp.value = '';
      applyQuery();
      setTimeout(() => inp.focus(), 0);
    }
  };

  if (filterPanelOpen && refocusFilterSearch) {
    refocusFilterSearch = false;
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
}

function renderList(main, listId) {
  const meta = LISTS.find((l) => l.id === listId);
  let tasks = tasksIn(listId);
  const total = tasks.length;

  // Textfilter (Groß-/Kleinschreibung egal): Titel, Tags, Warte-auf, Notiz-Text
  const q = listSearch.trim().toLowerCase();
  if (q) tasks = tasks.filter((t) => matchesSearch(t, q));

  // Tag-Zähler: nach Suche, vor Tag-Filter (zeigt, was die Auswahl bringt)
  const tagCounts = new Map();
  for (const t of tasks) for (const g of t.tags || []) tagCounts.set(g, (tagCounts.get(g) || 0) + 1);
  filterTags = filterTags.filter((g) => tagCounts.has(g));
  if (filterTags.length) tasks = tasks.filter((t) => filterTags.every((g) => (t.tags || []).includes(g)));

  // Sortierung nach gespeicherter Wahl dieser Liste
  tasks = sortTasks(tasks, listId);

  const shown = tasks.length;
  const taskWord = total === 1 ? tr('Aufgabe') : tr('Aufgaben');
  const subText = q || filterTags.length
    ? tr('{shown} von {total} {tasks} (gefiltert)', { shown, total, tasks: taskWord })
    : (listId === 'done'
      ? tr('{shown} erledigte {tasks}', { shown, tasks: shown === 1 ? tr('Aufgabe') : tr('Aufgaben') })
      : tr('{shown} offene {tasks}', { shown, tasks: shown === 1 ? tr('Aufgabe') : tr('Aufgaben') }));

  main.innerHTML = `
    <div class="list-bar list-bar-${listId}">
      <h1>${iconSvg(meta.icon, `icon-${meta.color} title-icon`)}${meta.name}</h1>
      <div class="subtitle">${subText}${listId === 'done' ? ` · <button class="trash-link" id="open-trash-btn">${iconSvg('trash-2', 'icon-danger button-icon')} ${tr('Papierkorb')}</button>` : ''}</div>
      ${(listId === 'working' || listId === 'done') ? '' : `
      <div class="quickadd">
        <input id="qa" data-testid="quick-add-input" placeholder="${tr('Neue Aufgabe … (Enter)')}" autofocus />
        <button id="qa-btn" data-testid="quick-add-btn">${tr('Hinzufügen')}</button>
      </div>`}
    </div>
    <div class="search-row">
      <span class="search-icon">${iconSvg('search', 'icon-search')}</span>
      <input id="list-search" data-testid="search-input" placeholder="${tr('Aufgaben durchsuchen …')}" value="" />
      ${listSearch ? `<button id="search-clear" title="${tr('Filter löschen')}">✕</button>` : ''}
    </div>
    <div class="list-toolbar">
      <div class="filter-wrap">
        <button type="button" class="filter-btn" id="filter-btn" aria-haspopup="dialog" aria-expanded="false"></button>
        <div class="filter-pop" id="filter-pop" role="dialog" aria-label="${tr('Nach Tags filtern')}" hidden>
          <div class="filter-search">
            <span class="search-icon">${iconSvg('search', 'icon-search')}</span>
            <input id="filter-search" placeholder="${tr('Tag filtern …')}" value="" aria-label="${tr('Tags durchsuchen …')}" />
          </div>
          <div class="filter-list" id="filter-list" role="listbox" aria-multiselectable="true"></div>
          <div class="filter-foot" id="filter-foot"></div>
        </div>
      </div>
      <div class="active-filters" id="active-filters"></div>
      <span class="toolbar-spacer"></span>
      <div class="sort-pills" id="sort-pills" data-testid="sort-pills"></div>
    </div>
    <div class="task-list" id="task-list" data-testid="task-list"></div>
    <div class="empty" style="display:none">${q ? tr('Nichts gefunden.') : `${tr('Nichts offen.')} ${iconSvg('sparkles', 'icon-done inline-icon')}`}</div>
  `;
  // Suchfeld mit Wert + Fokus/Caret wiederherstellen (render() baut neu)
  $('#open-trash-btn')?.addEventListener('click', openTrashModal);
  const searchInput = $('#list-search');
  searchInput.value = listSearch;
  let caret = null;
  searchInput.oninput = () => {
    listSearch = searchInput.value;
    caret = searchInput.selectionStart;
    render();
    const inp = $('#list-search');
    if (inp) { inp.focus(); inp.setSelectionRange(caret, caret); }
  };
  searchInput.onkeydown = (e) => {
    if (e.key === 'Escape') { listSearch = ''; render(); }
  };
  const clearBtn = $('#search-clear');
  if (clearBtn) clearBtn.onclick = () => { listSearch = ''; render(); };

  buildSortPills($('#sort-pills'), listId, (field, dir) => {
    setSort(listId, field, dir);
    render();
  });
  renderTagFilter(main, tagCounts);

  const listEl = $('#task-list');
  if (listId !== 'working' && listId !== 'done') {
    const add = () => {
      const v = $('#qa').value.trim();
      if (!v) return;
      addTask(v, listId);
      render();
      $('#qa')?.focus();
    };
    $('#qa-btn').onclick = add;
    $('#qa').onkeydown = (e) => { if (e.key === 'Enter') add(); };
  }

  if (!tasks.length) { main.querySelector('.empty').style.display = ''; return; }

  for (const t of tasks) listEl.appendChild(taskRow(t));
}

function taskRow(t) {
  const el = document.createElement('div');
  el.dataset.testid = 'task-row';
  el.dataset.taskId = t.id;
  el.className = 'task' + (t.done ? ' done' : '') +
    (view.type === 'list' && view.list === 'working' ? ' always-work' : '');
  // „angelegt“ nur in der Aufgaben-Detailansicht; in Listen: wartet auf + fällig
  let meta = t.done ? `${tr('erledigt')} ${fmtTime(t.completedAt)}` : (t.waitingFor ? `${tr('wartet auf')} ${t.waitingFor} · ` : '');
  // Fällig bleibt rechts; ohne Fälligkeit wird der Platz reserviert (bündig untereinander)
  const dueSlot = t.done ? '' : `<span class="due-slot">${t.due ? `${iconSvg('calendar-days', 'icon-due')}${fmtDateShort(t.due)}` : ''}</span>`;
  const prio = `<span class="prio ${prioClass(t.priority)}">P${t.priority || 5}</span>`;
  // Kategorie-Icon vor der Priorität – nur in der OVERVIEW-Listenansicht (Aufgaben aus verschiedenen Listen)
  const listMeta = (view.type === 'kanban' && overviewMode === 'list') ? LISTS.find((l) => l.id === t.list) : null;
  const listIco = listMeta ? `<span class="list-ico" title="${listMeta.name}">${iconSvg(listMeta.icon, `icon-${listMeta.color}`)}</span>` : '';
  const tags = (t.tags || []).map((g) => `<span class="tag" data-tag="${g}">${g}</span>`).join('');
  const subs = subBadge(t);
  const workBtnActive = !(t.done || t.list === 'working');
  // Platzhalter (unsichtbar) halten die rechte Spalte bündig, auch wenn es keinen Arbeit-Button gibt
  const workBtn = workBtnActive
    ? `<button class="work-btn" title="${tr('Daran arbeiten (wechsel nach WORKING ON, heute protokollieren)')}">${iconSvg('play', 'icon-work button-icon')}</button>`
    : `<button class="work-btn work-btn-hidden" tabindex="-1" aria-hidden="true">${iconSvg('play', 'icon-work button-icon')}</button>`;
  el.innerHTML = `
    <div class="check" data-testid="task-check" title="${tr('Erledigt')}"></div>
    <span class="prio-slot">${listIco}${prio}</span>
    <span class="title" data-testid="task-title"></span>
    ${tags}${subs}
    <span class="meta">${meta}${dueSlot}</span>
    ${workBtn}
    <button class="del" title="${tr('Löschen')}">${iconSvg('trash-2', 'icon-danger button-icon')}</button>
  `;
  el.querySelector('.title').textContent = t.title;
  for (const g of el.querySelectorAll('.tag')) {
    g.onclick = (e) => {
      e.stopPropagation();
      const tag = g.dataset.tag;
      filterTags = filterTags.includes(tag) ? filterTags.filter((x) => x !== tag) : [...filterTags, tag];
      render();
    };
  }
  el.querySelector('.check').onclick = (e) => {
    e.stopPropagation();
    if (t.done) reopenTask(t); else completeTask(t);
    render();
  };
  el.querySelector('.del').onclick = (e) => {
    e.stopPropagation();
    askConfirm(tr('Aufgabe „{title}“ wirklich löschen?', { title: t.title || tr('(ohne Titel)') }), () => {
      data.tasks = data.tasks.filter((x) => x.id !== t.id);
      deleteTaskRemote(t.id); render();
    }, tr('Löschen'));
  };
  el.querySelector('.work-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    startWork(t);
    render();
  });
  el.onclick = () => {
    if (suppressNextClick) { suppressNextClick = false; return; }
    openTask(t.id);
  };
  makeDraggable(el, t);
  return el;
}


/* ----- Tag-Verwaltung ----- */
// Tag-Registry: bekannte Tags bleiben bestehen, auch wenn kein Task sie mehr verwendet
function registerTags(tags) {
  for (const g of tags || []) {
    if (!g) continue;
    if (!data.tags.some((x) => x.toLowerCase() === g.toLowerCase())) data.tags.push(g);
  }
}

function allTagCounts() {
  const map = new Map();
  for (const g of data.tags || []) map.set(g, 0);
  for (const t of data.tasks) {
    for (const g of t.tags || []) map.set(g, (map.get(g) || 0) + 1);
  }
  return [...map.entries()].map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

let tagsSearch = '';
const tagsOpen = new Set();

function renderTags(main) {
  const all = allTagCounts();
  const q = tagsSearch.trim().toLowerCase();
  const tags = q ? all.filter((x) => x.tag.toLowerCase().includes(q)) : all;

  main.innerHTML = `
    <h1>${iconSvg('tag', 'icon-tags title-icon')}TAGS</h1>
    <div class="subtitle">${tags.length} ${tr(tags.length === 1 ? 'Tag' : 'Tags')}${q ? tr(' (gefiltert aus {n})', { n: all.length }) : ''}</div>
    <div class="search-row">
      <span class="search-icon">${iconSvg('search', 'icon-search')}</span>
      <input id="tags-search" placeholder="${tr('Tags durchsuchen …')}" />
    </div>
    <div class="tag-admin-list" id="tag-admin-list"></div>
    <div class="empty" style="display:none">${tr('Keine Tags gefunden.')}</div>
  `;

  const searchInput = $('#tags-search');
  searchInput.value = tagsSearch;
  let caret = null;
  searchInput.oninput = () => {
    tagsSearch = searchInput.value;
    caret = searchInput.selectionStart;
    render();
    const inp = $('#tags-search');
    if (inp) { inp.focus(); inp.setSelectionRange(caret, caret); }
  };
  searchInput.onkeydown = (e) => { if (e.key === 'Escape') { tagsSearch = ''; render(); } };

  const list = $('#tag-admin-list');
  if (!tags.length) {
    main.querySelector('.empty').style.display = '';
    return;
  }

  const tasksWithTag = (tag) => data.tasks.filter((t) => (t.tags || []).some((g) => g.toLowerCase() === tag.toLowerCase()));

  for (const { tag, count } of tags) {
    const row = document.createElement('div');
    row.className = 'tag-admin-row' + (tagsOpen.has(tag.toLowerCase()) ? ' open' : '');
    row.innerHTML = `
      <span class="t"></span>
      <span class="meta">${count} ${count === 1 ? 'Task' : 'Tasks'}</span>
      <button class="adm-rename" title="${tr('Umbenennen (Name eines vorhandenen Tags = zusammenführen)')}">${iconSvg('pencil-line', 'icon-accent button-icon')}</button>
      <button class="adm-del" title="${tr('Tag von allen Aufgaben entfernen')}">${iconSvg('trash-2', 'icon-danger button-icon')}</button>
    `;
    row.querySelector('.t').textContent = '#' + tag;
    row.onclick = () => {
      tagsOpen.has(tag.toLowerCase()) ? tagsOpen.delete(tag.toLowerCase()) : tagsOpen.add(tag.toLowerCase());
      render();
    };
    row.querySelector('.adm-rename').onclick = (e) => { e.stopPropagation(); startTagRename(row, tag); };
    row.querySelector('.adm-del').onclick = (e) => {
      e.stopPropagation();
      const removeMsg = count > 0
        ? tr('Tag "{tag}" von {count} Aufgabe(n) entfernen?', { tag, count })
        : tr('Tag "{tag}" entfernen?', { tag });
      askConfirm(removeMsg, () => {
        for (const t of data.tasks) {
          t.tags = (t.tags || []).filter((g) => g.toLowerCase() !== tag.toLowerCase());
          if (!t.tags.length) delete t.tags;
        }
        // Registry: Tag endgültig entfernen
        data.tags = (data.tags || []).filter((g) => g.toLowerCase() !== tag.toLowerCase());
        filterTags = filterTags.filter((g) => g.toLowerCase() !== tag.toLowerCase());
        tagsOpen.clear();
        window.api.deleteTag(tag).catch((e) => console.error('[deleteTag]', e));
        render();
      }, tr('Entfernen'));
    };
    list.appendChild(row);

    if (tagsOpen.has(tag.toLowerCase())) {
      for (const t of tasksWithTag(tag)) {
        const mini = document.createElement('div');
        mini.className = 'tag-admin-task';
        mini.innerHTML = `<span class="t"></span><span class="meta">${LISTS.find((l) => l.id === t.list)?.name || t.list}</span>`;
        mini.querySelector('.t').textContent = t.title;
        mini.onclick = (e) => { e.stopPropagation(); openTask(t.id); };
        list.appendChild(mini);
      }
    }
  }
}

function startTagRename(row, tag) {
  const tEl = row.querySelector('.t');
  if (!tEl || row.querySelector('.rename-input')) return;
  const input = document.createElement('input');
  input.className = 'rename-input';
  input.value = tag;
  tEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    const nn = input.value.trim();
    if (!nn || nn.toLowerCase() === tag.toLowerCase()) { render(); return; }
    const doRename = () => {
      // Registry mit umbenennen (Zusammenführen = Dedupe)
      const seenReg = new Set();
      data.tags = (data.tags || [])
        .map((g) => (g.toLowerCase() === tag.toLowerCase() ? nn : g))
        .filter((g) => { const k = g.toLowerCase(); if (seenReg.has(k)) return false; seenReg.add(k); return true; });
      // Umbenennen; Ziel existiert bereits (case-insensitive) = Zusammenführen
      for (const t of data.tasks) {
        if (!(t.tags || []).some((g) => g.toLowerCase() === tag.toLowerCase())) continue;
        const seen = new Set();
        t.tags = (t.tags || [])
          .map((g) => (g.toLowerCase() === tag.toLowerCase() ? nn : g))
          .filter((g) => { const k = g.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
      }
      filterTags = filterTags.map((g) => (g.toLowerCase() === tag.toLowerCase() ? nn : g));
      tagsOpen.clear();
      window.api.renameTag(tag, nn).catch((e) => console.error('[renameTag]', e));
      render();
    };
    const clash = allTagCounts().find((x) => x.tag.toLowerCase() === nn.toLowerCase() && x.tag.toLowerCase() !== tag.toLowerCase());
    if (clash) {
      askConfirm(tr('"{tag}" existiert bereits — die Aufgaben werden zusammengeführt?', { tag: clash.tag }), doRename, tr('Zusammenführen'));
    } else {
      doRename();
    }
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    if (e.key === 'Escape') { done = true; render(); }
  };
  input.onblur = commit;
}

/* ----- Diary ----- */
function renderDiary(main) {
  main.innerHTML = `
    <h1>${iconSvg('calendar-days', 'icon-diary title-icon')}DIARY</h1>
    <div class="subtitle">${tr('Was habe ich wann gemacht – pro Tag gespeichert')}</div>
    <div class="day-grid" id="day-grid"></div>
  `;
  const grid = $('#day-grid');
  const today = todayStr();
  const days = new Set([today]);
  for (const t of data.tasks) {
    if (t.completedAt) days.add(t.completedAt.slice(0, 10));
    days.add(t.createdAt.slice(0, 10));
  }
  for (const d of Object.keys(data.days)) days.add(d);
  const sorted = [...days].sort().reverse().slice(0, 60);

  for (const d of sorted) {
    const { done, worked } = dayTasks(d);
    if (d !== today && !done.length && !worked.length && !(data.days[d]?.notes || '').trim()) continue;
    const row = document.createElement('div');
    row.className = 'day-row' + (d === today ? ' today' : '');
    const label = d === today ? tr('Heute · {date}', { date: fmtDate(d) }) : fmtDate(d);
    const wochentag = new Intl.DateTimeFormat(i18n.getLocale(), { weekday: 'long' }).format(new Date(d + 'T12:00:00'));
    row.innerHTML = `
      <span class="d-name">${label}</span>
      <span class="d-info">${wochentag}</span>
      ${done.length ? `<span class="d-chip">${iconSvg('circle-check', 'icon-done chip-icon')}${done.length} ${tr('erledigt')}</span>` : ''}
      ${worked.length ? `<span class="d-chip worked">${iconSvg('wrench', 'icon-worked chip-icon')}${worked.length}</span>` : ''}
      ${dayHours(d) > 0 ? `<span class="d-chip hours">${iconSvg('clock', 'icon-hours chip-icon')}${fmtHours(dayHours(d))}</span>` : ''}
      ${(data.days[d]?.notes || '').trim() ? `<span class="d-chip note">${iconSvg('file-text', 'icon-notes chip-icon')}${tr('Notiz')}</span>` : ''}
    `;
    row.onclick = () => { view = { type: 'day', date: d }; render(); };
    grid.appendChild(row);
  }
}

function renderWeek(main, anchorDateStr) {
  const dates = weekDates(anchorDateStr);
  const mon = dates[0];
  const sun = dates[6];
  const monD = new Date(mon + 'T12:00:00');
  const sunD = new Date(sun + 'T12:00:00');
  const prevAnchor = localDateStr(new Date(monD.getTime() - 864e5));
  const nextAnchor = localDateStr(new Date(sunD.getTime() + 864e5));
  const rangeLabel = `${fmtDate(mon)} – ${fmtDate(sun)}`;
  const kw = isoWeek(mon);

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  main.innerHTML = `
    <div class="day-head">
      <button class="day-nav" id="w-prev" title="${tr('Vorherige Woche')}">‹</button>
      <div>
        <h1>${iconSvg('calendar-days', 'icon-diary title-icon')}${tr('Wochenansicht · KW {week}', { week: kw })}</h1>
        <div class="subtitle">${rangeLabel}</div>
      </div>
      <button class="day-nav" id="w-next" title="${tr('Nächste Woche')}">›</button>
      <span style="flex:1"></span>
      <button class="ghost-btn" id="w-back-diary" type="button">${tr('Tagebuch')}</button>
    </div>
    <div class="week-grid" id="week-grid"></div>
  `;

  $('#w-prev').onclick = () => { view = { type: 'week', date: prevAnchor }; render(); };
  $('#w-next').onclick = () => { view = { type: 'week', date: nextAnchor }; render(); };
  $('#w-back-diary').onclick = () => { view = { type: 'diary' }; render(); };

  const grid = $('#week-grid');
  for (let i = 0; i < dates.length; i++) {
    const dateStr = dates[i];
    const isWeekend = i >= 5;
    const { worked } = dayTasks(dateStr);
    const extras = ((data.days[dateStr] || {}).extras) || [];
    const commentsFor = (t) => (t.comments || [])
      .filter((c) => c.createdAt.startsWith(dateStr))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const hasComments = worked.some((t) => commentsFor(t).length > 0);
    const hasActivity = worked.length > 0 || extras.length > 0 || hasComments;
    if (isWeekend && !hasActivity) continue;

    const d = new Date(dateStr + 'T12:00:00');
    const weekday = new Intl.DateTimeFormat(i18n.getLocale(), { weekday: 'long' }).format(d);
    const isToday = dateStr === todayStr();
    const totalHours = dayHours(dateStr);

    const dayEl = document.createElement('section');
    dayEl.className = 'week-day' + (isToday ? ' today' : '') + (!hasActivity ? ' empty' : '');

    let itemsHtml = '';
    if (!hasActivity) {
      itemsHtml = `<div class="week-empty">${tr('Keine Einträge')}</div>`;
    } else {
      for (const t of worked) {
        const hours = getHours(t, dateStr);
        const hoursTxt = hours > 0 ? `<span class="week-hours">${iconSvg('clock', 'icon-hours chip-icon')}${esc(fmtHours(hours))}</span>` : '';
        const cs = commentsFor(t);
        const commentsHtml = cs.length ? `
          <div class="week-comments">
            ${cs.map((c) => `
              <div class="week-comment">
                <span class="week-comment-text">${esc(c.text)}</span>
                <span class="week-comment-time">${esc(fmtTime(c.createdAt))}</span>
              </div>`).join('')}
          </div>` : '';
        itemsHtml += `
          <div class="week-item">
            <div class="week-item-head">
              <span class="week-item-title">${esc(t.title || '(ohne Titel)')}</span>
              ${hoursTxt}
            </div>
            ${commentsHtml}
          </div>`;
      }
      for (const ex of extras) {
        const hoursTxt = ex.hours ? `<span class="week-hours">${iconSvg('clock', 'icon-hours chip-icon')}${esc(fmtHours(ex.hours))}</span>` : '';
        itemsHtml += `
          <div class="week-item week-item-extra">
            <div class="week-item-head">
              <span class="week-item-title">${iconSvg('globe', 'icon-overview chip-icon')}${esc(ex.title || '(ohne Titel)')}</span>
              ${hoursTxt}
            </div>
          </div>`;
      }
    }

    dayEl.innerHTML = `
      <div class="week-day-head">
        <div class="week-day-name">${esc(weekday)}${isToday ? tr(' · Heute') : ''}</div>
        <div class="week-day-date">${esc(fmtDate(dateStr))}</div>
        <div class="week-day-meta">
          ${totalHours > 0 ? `<span class="d-chip hours">${iconSvg('clock', 'icon-hours chip-icon')}${esc(fmtHours(totalHours))}</span>` : ''}
          ${worked.length ? `<span class="d-chip worked">${iconSvg('wrench', 'icon-worked chip-icon')}${worked.length}</span>` : ''}
        </div>
      </div>
      <div class="week-day-body">${itemsHtml}</div>
    `;
    grid.appendChild(dayEl);
  }
}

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
        <div class="subtitle">${tr('{done} erledigt · {worked} bearbeitet', { done: done.length, worked: worked.length + ((data.days[dateStr] || {}).extras || []).length })}</div>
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
        <span class="dc-count" id="extras-count" title="${tr('Einträge ohne Aufgabe')}">${((data.days[dateStr] || {}).extras || []).length}</span>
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
        if (suppressNextClick) { suppressNextClick = false; return; }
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

  // Sonstiges (ohne Task): Titel + Stunden, tages-lokal in data.days
  const getExtras = () => (data.days[dateStr] && data.days[dateStr].extras) || [];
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
        const dd = data.days[dateStr];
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
    data.days[dateStr] = data.days[dateStr] || {};
    data.days[dateStr].extras = data.days[dateStr].extras || [];
    const ex = { id: uid(), title: v, hours: 0 };
    data.days[dateStr].extras.push(ex);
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
      const tasks = data.tasks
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

  $('#d-prev').onclick = () => { view = { type: 'day', date: prev }; render(); };
  $('#d-next').onclick = () => { view = { type: 'day', date: next }; render(); };

  const day = data.days[dateStr] || (data.days[dateStr] = { notes: '' });
  buildEditor($('#day-editor'), () => day.notes, (html) => {
    day.notes = html;
    queueMutation('day-notes:' + dateStr, (opts) => window.api.setDayNotes(dateStr, day.notes, opts));
  });
}

/* ---------- Editor (contenteditable) ---------- */
/* Läuft gerade ein Screenshot-Clipboard-Poll? (verhindert Doppel-Starts) */
let shotPoll = null;

function buildEditor(wrap, getHtml, setHtml) {
  wrap.innerHTML = `
    <div class="toolbar">
      <button data-cmd="bold" title="${tr('Fett')}"><b>B</b></button>
      <button data-cmd="italic" title="${tr('Kursiv')}"><i>I</i></button>
      <button data-cmd="underline" title="${tr('Unterstrichen')}"><u>U</u></button>
      <button data-cmd="insertUnorderedList" title="${tr('Aufzählung')}">• ${tr('Liste')}</button>
      <button data-cmd="insertOrderedList" title="${tr('nummerierte Liste')}">1. ${tr('Liste')}</button>
      <button data-block="checklist" title="${tr('Checkliste')}">${iconSvg('list-checks', 'icon-accent button-icon')} Check</button>
      <button data-block="h2" title="${tr('Überschrift (an/aus)')}">H2</button>
      <button data-act="link" title="${tr('Link einfügen (https://…)')}">${iconSvg('link', 'icon-accent button-icon')} Link</button>
      <button data-act="image" title="${tr('Bild einfügen')}">${iconSvg('image', 'icon-accent button-icon')} Bild</button>
      <button data-act="shot" title="${tr('Startet das Screenshot-Tool des Systems und fügt das neue Bild am Cursor ein. Unter Windows öffnet sich das Snipping-Overlay (Win+Shift+S-UI); unter Linux das Capture-Tool (gnome-screenshot/spectacle/flameshot/grim – überschreibbar mit MYTODOS_SCREENSHOT_CMD)')}">${iconSvg('camera', 'icon-accent button-icon')} Screenshot</button>
    </div>
    <div class="editor" contenteditable="true"></div>
    <input type="file" accept="image/*" style="display:none" />
  `;
  const ed = wrap.querySelector('.editor');
  ed.innerHTML = getHtml() || '';

  // Bildgröße: Bild anklicken -> Auswahlrahmen + Ziehpunkt unten rechts, dynamisch ziehen;
  // Rahmen/Griff sind schwebende Overlays (verunreinigen die Notiz-HTML nicht), Breite (%) bleibt im HTML
  let imgHandle = null, imgFrame = null, imgCur = null, imgDrag = null;
  const hideImgHandle = () => {
    if (imgHandle) { imgHandle.remove(); imgHandle = null; }
    if (imgFrame) { imgFrame.remove(); imgFrame = null; }
    imgCur = null;
  };
  const positionImgHandle = () => {
    if (!imgHandle || !imgCur || !imgCur.isConnected) return;
    const wr = wrap.getBoundingClientRect(), ir = imgCur.getBoundingClientRect();
    imgHandle.style.left = (ir.right - wr.left - 7) + 'px';
    imgHandle.style.top = (ir.bottom - wr.top - 7) + 'px';
    imgFrame.style.left = (ir.left - wr.left - 3) + 'px';
    imgFrame.style.top = (ir.top - wr.top - 3) + 'px';
    imgFrame.style.width = (ir.width + 4) + 'px';
    imgFrame.style.height = (ir.height + 4) + 'px';
  };
  const selectImg = (img) => {
    if (getComputedStyle(wrap).position === 'static') wrap.style.position = 'relative';
    imgCur = img;
    if (!imgHandle) {
      imgFrame = document.createElement('div');
      imgFrame.className = 'img-frame';
      wrap.appendChild(imgFrame);
      imgHandle = document.createElement('div');
      imgHandle.className = 'img-handle';
      imgHandle.title = tr('Ziehen zum Ändern der Bildgröße');
      imgHandle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!imgCur || !imgCur.isConnected) return;
        const ir = imgCur.getBoundingClientRect();
        imgDrag = { startX: e.clientX, startW: ir.width, edW: ed.getBoundingClientRect().width };
        document.body.style.cursor = 'nwse-resize';
      });
      wrap.appendChild(imgHandle);
    }
    positionImgHandle();
  };
  document.addEventListener('mousemove', (e) => {
    if (!imgDrag || !imgCur || !imgCur.isConnected) return;
    const pct = Math.min(100, Math.max(8, Math.round(((imgDrag.startW + e.clientX - imgDrag.startX) / imgDrag.edW) * 100)));
    imgCur.style.width = pct + '%';
    positionImgHandle();
  });
  document.addEventListener('mouseup', () => {
    if (!imgDrag) return;
    imgDrag = null;
    document.body.style.cursor = '';
    setHtml(ed.innerHTML); // Breite persistent speichern
  });
  wrap.addEventListener('scroll', positionImgHandle, true);
  ed.addEventListener('click', (e) => {
    const img = e.target.closest && e.target.closest('img');
    if (img && ed.contains(img)) selectImg(img); else hideImgHandle();
  });
  // Rahmen/Griff entfernen, sobald das markierte Bild aus dem Editor verschwindet
  // (z. B. Rücktaste/Entf, Inhaltsaustausch via setHtml)
  new MutationObserver(() => {
    if (imgCur && !imgCur.isConnected) hideImgHandle();
  }).observe(ed, { childList: true, subtree: true });
  // Markiertes Bild per Entf/Rücktaste löschen (Esc hebt die Markierung auf)
  ed.addEventListener('keydown', (e) => {
    if (!imgCur) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      imgCur.remove();
      hideImgHandle();
      setHtml(ed.innerHTML);
    } else if (e.key === 'Escape') {
      hideImgHandle();
    }
  });

  function placeCaretAtEnd(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  let savedRange = null;
  const selValid = (r) => r && r.startContainer && r.startContainer.isConnected && ed.contains(r.startContainer);
  // Selektion immer aktuell mitschneiden (auch nach DOM-Tausch im Toggle)
  if (selHandler) document.removeEventListener('selectionchange', selHandler);
  selHandler = () => {
    const s = window.getSelection();
    if (s.rangeCount && selValid(s.getRangeAt(0))) savedRange = s.getRangeAt(0).cloneRange();
  };
  document.addEventListener('selectionchange', selHandler);
  const saveSel = () => {
    const s = window.getSelection();
    if (s.rangeCount && selValid(s.getRangeAt(0))) savedRange = s.getRangeAt(0).cloneRange();
  };
  const restoreSel = () => {
    const s = window.getSelection();
    const cur = s.rangeCount ? s.getRangeAt(0) : null;
    if (selValid(cur)) return; // aktuelle Selektion ist brauchbar, nichts restaurieren
    if (selValid(savedRange)) { s.removeAllRanges(); s.addRange(savedRange); }
  };

  ed.oninput = () => { setHtml(ed.innerHTML); };
  ed.onkeyup = saveSel;
  ed.onmouseup = saveSel;

  // Checkliste: Klick auf Punkt toggelt
  ed.addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (li && li.parentElement.classList.contains('checklist')) {
      li.classList.toggle('checked');
      setHtml(ed.innerHTML);
    }
  });

  // Toolbar
  for (const btn of wrap.querySelectorAll('.toolbar button')) {
    btn.onmousedown = (e) => e.preventDefault(); // Selection nicht verlieren
    btn.onclick = () => {
      ed.focus();
      restoreSel();
      if (btn.dataset.cmd) {
        document.execCommand(btn.dataset.cmd, false, btn.dataset.value || null);
      } else if (btn.dataset.block === 'h2') {
        // Toggle ohne execCommand (Chromium hinterlässt sonst leere Überschriftenreste)
        const sel = window.getSelection();
        const node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
        const block0 = node ? node.closest('h1, h2, h3, h4, h5, h6, p, div') : null;
        const block = (block0 === ed) ? null : block0; // Editor-Container selbst niemals verschlucken!
        if (block && /^H[1-6]$/.test(block.tagName)) {
          const p = document.createElement('p');
          p.innerHTML = block.innerHTML;
          block.replaceWith(p);
          placeCaretAtEnd(p);
        } else if (block && block.tagName !== 'LI') {
          const h2 = document.createElement('h2');
          h2.innerHTML = block.innerHTML;
          block.replaceWith(h2);
          placeCaretAtEnd(h2);
        } else {
          document.execCommand('formatBlock', false, 'h2');
        }
        // leere Überschriftenreste aufräumen (verursachen große Lücken)
        for (const h of ed.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
          if (!h.textContent.trim() && !h.querySelector('img')) h.remove();
        }
      } else if (btn.dataset.block === 'checklist') {
        document.execCommand('insertUnorderedList');
        const sel = window.getSelection();
        let li = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement).closest('li') : null;
        if (li) {
          const ul = li.parentElement;
          ul.classList.add('checklist');
          setHtml(ed.innerHTML);
        }
      } else if (btn.dataset.act === 'link') {
        // Inline-URL-Eingabe (Electron kennt kein window.prompt)
        const oldBar = wrap.querySelector('.link-bar');
        if (oldBar) oldBar.remove();
        const bar = document.createElement('div');
        bar.className = 'link-bar';
        bar.innerHTML = `<input type="text" placeholder="URL (https://…)"><button class="ok">Einfügen</button><button class="cancel">Abbrechen</button>`;
        wrap.querySelector('.toolbar').after(bar);
        const input = bar.querySelector('input');
        input.focus();
        const apply = () => {
          let url = input.value.trim();
          if (!url) { bar.remove(); return; }
          if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
          ed.focus();
          restoreSel();
          const s = window.getSelection();
          if (s && !s.isCollapsed && ed.contains(s.anchorNode)) {
            document.execCommand('createLink', false, url); // Markierung wird verlinkt
          } else {
            document.execCommand('insertHTML', false, `<a href="${url}" target="_blank">${url}</a>`);
          }
          bar.remove();
          setHtml(ed.innerHTML);
        };
        bar.querySelector('.ok').onclick = apply;
        bar.querySelector('.cancel').onclick = () => bar.remove();
        input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } if (e.key === 'Escape') bar.remove(); };
      } else if (btn.dataset.act === 'image') {
        const file = wrap.querySelector('input[type=file]');
        file.onchange = async () => {
          // Wie Paste/Drop: Bild am gespeicherten Cursor in den Editor einfügen
          if (file.files[0]) await insertImageFile(file.files[0], (html) => { restoreSel(); document.execCommand('insertHTML', false, html); setHtml(ed.innerHTML); });
          file.value = '';
        };
        file.click();
      } else if (btn.dataset.act === 'shot') {
        if (shotPoll) return; // es läuft schon ein Warten auf einen Screenshot
        btn.disabled = true;
        const insert = (html) => { ed.focus(); restoreSel(); document.execCommand('insertHTML', false, html); setHtml(ed.innerHTML); };
        (async () => {
          const before = await readClipboardShot();
          let launched = false;
          try { launched = !!(await window.electronBridge?.launchScreenshot?.()); } catch {}
          if (!launched) launched = launchScreenshotViaScheme(); // Browser-Fallback über URL-Schema
          if (launched) {
            // Tool gestartet: warten, bis ein NEUES Bild (andere Signatur) in der Zwischenablage landet
            await waitForShot((sig) => sig !== (before?.sig || ''), insert, 60000);
          } else if (before) {
            await uploadAndInsertShot(before, insert);
          } else {
            // Kein Tool startbar und kein Bild da: warten, bis eines auftaucht (z. B. Nutzer macht Shot jetzt)
            await waitForShot(() => true, insert, 15000);
          }
        })().finally(() => { btn.disabled = false; });
      }
      setHtml(ed.innerHTML);
    };
  }

  // Bilder einfügen (Paste & Drop)
  ed.addEventListener('paste', async (e) => {
    const items = [...(e.clipboardData?.items || [])].filter((i) => i.type.startsWith('image/'));
    if (!items.length) {
      // Nackte URL in der Zwischenablage -> automatisch als Link einfügen
      const text = (e.clipboardData?.getData('text/plain') || '').trim();
      if (text && /^https?:\/\/\S+$/i.test(text)) {
        e.preventDefault();
        saveSel();
        restoreSel();
        document.execCommand('insertHTML', false, `<a href="${text}" target="_blank">${text}</a>`);
        setHtml(ed.innerHTML);
      }
      return;
    }
    e.preventDefault();
    saveSel();
    for (const item of items) {
      const file = item.getAsFile();
      if (file) await insertImageFile(file, (html) => { restoreSel(); document.execCommand('insertHTML', false, html); setHtml(ed.innerHTML); });
    }
  });

  // Klick auf einen Link im Editor -> externer Browser
  ed.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && a.href) {
      e.preventDefault();
      e.stopPropagation();
      window.api.openExternal(a.href);
    }
  });

  ed.addEventListener('dragover', (e) => { e.preventDefault(); ed.classList.add('drop-active'); });
  ed.addEventListener('dragleave', () => ed.classList.remove('drop-active'));
  ed.addEventListener('drop', async (e) => {
    e.preventDefault();
    ed.classList.remove('drop-active');
    saveSel();
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
    for (const f of files) {
      await insertImageFile(f, (html) => { restoreSel(); document.execCommand('insertHTML', false, html); setHtml(ed.innerHTML); });
    }
  });
}

async function insertImageFile(file, insert) {
  const dataUrl = await new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.readAsDataURL(file);
  });
  const [meta, b64] = dataUrl.split(',');
  const mime = meta.match(/data:(.*?);/)[1];
  const imgUrl = await window.api.saveImage(mime, b64, file.name);
  const src = (imgUrl.startsWith('/') || imgUrl.startsWith('http') || imgUrl.startsWith('appimg:'))
    ? imgUrl
    : ('appimg:///' + imgUrl);
  insert(`<img src="${src}"><br>`);
}

/* Screenshot-Button: startet (in Electron) das Capture-Tool des Systems und fuegt danach das
   neue Bild aus der Zwischenablage am Cursor ein. Im Browser ueber URL-Schema
   (Windows: ms-screenclip:, Linux: mytodos-shot:, ueber localStorage 'mytodos-shot-scheme'
   ueberschreibbar); ohne Schema: vorhandenes Bild sofort einfuegen, sonst max. 15 s warten. */
async function readClipboardShot() {
  try {
    if (window.electronBridge?.readClipboardImage) return await window.electronBridge.readClipboardImage();
    return (await window.api.readClipboardImage?.()) || null;
  } catch { return null; }
}

async function uploadAndInsertShot(img, insert) {
  const url = await window.api.saveImage(img.mime, img.base64, img.filename || 'screenshot.png');
  const src = (url.startsWith('/') || url.startsWith('http') || url.startsWith('appimg:')) ? url : ('appimg:///' + url);
  insert?.(`<img src="${src}"><br>`);
}

/* Browser: Capture-Tool per registriertem URL-Schema starten (der Browser fragt ggf. nach) */
function launchScreenshotViaScheme() {
  const url = /Windows/i.test(navigator.userAgent)
    ? 'ms-screenclip:'
    : (localStorage.getItem('mytodos-shot-scheme') || 'mytodos-shot:');
  if (!url) return false;
  try {
    const a = document.createElement('a');
    a.href = url;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  } catch { return false; }
}

/* Wartet, bis ein Bild in der Zwischenablage liegt, das accepted(sig) erfuellt, und fuegt es ein */
function waitForShot(accepted, insert, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    const id = setInterval(async () => {
      const img = await readClipboardShot();
      if (img && accepted(img.sig || '')) {
        clearInterval(id); if (shotPoll === id) shotPoll = null;
        try { await uploadAndInsertShot(img, insert); } catch (err) { console.error('[screenshot]', err); }
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(id); if (shotPoll === id) shotPoll = null;
        resolve();
      }
    }, 500);
    shotPoll = id;
  });
}

/* ----- Kanban-Board ----- */
const KANBAN_COLS = ['inbox', 'waiting', 'backlog', 'working'];
let overviewMode = (function () {
  try { return localStorage.getItem('overviewMode') === 'list' ? 'list' : 'kanban'; } catch { return 'kanban'; }
})();

/* Alle offenen Aufgaben über die vier Listen (für OVERVIEW) */
function overviewTasks() {
  let tasks = [
    ...tasksIn('inbox'), ...tasksIn('working'),
    ...tasksIn('backlog'), ...tasksIn('waiting'),
  ];
  const total = tasks.length;
  const q = listSearch.trim().toLowerCase();
  if (q) tasks = tasks.filter((t) => matchesSearch(t, q));
  const tagCounts = new Map();
  for (const t of tasks) for (const g of t.tags || []) tagCounts.set(g, (tagCounts.get(g) || 0) + 1);
  filterTags = filterTags.filter((g) => tagCounts.has(g));
  if (filterTags.length) tasks = tasks.filter((t) => filterTags.every((g) => (t.tags || []).includes(g)));
  // Kategorie-Filter (OVERVIEW): nur Aufgaben der gewählten Listen
  const listCounts = new Map();
  for (const t of tasks) listCounts.set(t.list, (listCounts.get(t.list) || 0) + 1);
  filterLists = filterLists.filter((id) => listCounts.has(id));
  if (filterLists.length) tasks = tasks.filter((t) => filterLists.includes(t.list));
  tasks = sortTasks(tasks, 'overview');
  return { tasks, total, tagCounts, listCounts, q };
}

/* Tooltip für abgeschnittene Kartentitel: erscheint nach kurzem Verweilen,
   nur wenn der Titel tatsächlich mehr als 2 Zeilen braucht. */
let ktTipEl = null;
let ktTipTimer = null;
function hideKtTip() {
  clearTimeout(ktTipTimer);
  ktTipTimer = null;
  ktTipEl?.classList.remove('show');
}
function showKtTip(anchor, text) {
  if (!ktTipEl) {
    ktTipEl = document.createElement('div');
    ktTipEl.className = 'kt-tip';
    document.body.appendChild(ktTipEl);
  }
  ktTipEl.textContent = text;
  ktTipEl.classList.add('show');
  const a = anchor.getBoundingClientRect();
  const t = ktTipEl.getBoundingClientRect();
  let top = a.bottom + 6;
  if (top + t.height > window.innerHeight - 8) top = Math.max(8, a.top - t.height - 6);
  const left = Math.min(Math.max(8, a.left), window.innerWidth - t.width - 8);
  ktTipEl.style.top = top + 'px';
  ktTipEl.style.left = left + 'px';
}

function renderOverview(main) {
  const { tasks, total, tagCounts, listCounts, q } = overviewTasks();
  const shown = tasks.length;
  const taskWord = total === 1 ? tr('Aufgabe') : tr('Aufgaben');
  const subText = (q || filterTags.length)
    ? tr('{shown} von {total} {tasks} (gefiltert)', { shown, total, tasks: taskWord })
    : tr('{shown} offene {tasks}', { shown, tasks: shown === 1 ? tr('Aufgabe') : tr('Aufgaben') });
  main.innerHTML = `
    <div class="list-bar list-bar-overview">
      <h1>${iconSvg('layout-dashboard', 'icon-overview title-icon')}OVERVIEW</h1>
      <div class="subtitle">${subText}${overviewMode === 'kanban' ? tr(' · Mit der Maus zwischen den Spalten ziehen · Sortierung gilt für alle Spalten') : ''}</div>
    </div>
    <div class="search-row">
      <div class="view-toggle" id="view-toggle" title="${tr('Ansicht umschalten')}">
        <button type="button" data-mode="kanban">Board</button>
        <button type="button" data-mode="list">${tr('Liste')}</button>
      </div>
      <div class="search-field">
        <span class="search-icon">${iconSvg('search', 'icon-search')}</span>
        <input id="list-search" data-testid="search-input" placeholder="${tr('Aufgaben durchsuchen …')}" value="" />
        ${listSearch ? `<button id="search-clear" title="${tr('Filter löschen')}">✕</button>` : ''}
      </div>
    </div>
    <div class="list-toolbar">
      <div class="filter-wrap">
        <button type="button" class="filter-btn" id="filter-btn" aria-haspopup="dialog" aria-expanded="false"></button>
        <div class="filter-pop" id="filter-pop" role="dialog" aria-label="${tr('Nach Tags filtern')}" hidden>
          <div class="filter-search">
            <span class="search-icon">${iconSvg('search', 'icon-search')}</span>
            <input id="filter-search" placeholder="${tr('Tag filtern …')}" value="" aria-label="${tr('Tags durchsuchen …')}" />
          </div>
          <div class="filter-list" id="filter-list" role="listbox" aria-multiselectable="true"></div>
          <div class="filter-foot" id="filter-foot"></div>
        </div>
      </div>
      <div class="active-filters" id="active-filters"></div>
      <span class="toolbar-spacer"></span>
      <div class="sort-pills" id="sort-pills"></div>
    </div>
    ${overviewMode === 'kanban' ? '<div class="kanban" id="kanban"></div>' : `
    <div class="task-list" id="task-list"></div>
    <div class="empty" style="display:none">${q ? tr('Nichts gefunden.') : `${tr('Nichts offen.')} ${iconSvg('sparkles', 'icon-done inline-icon')}`}</div>`}
  `;
  // Suchfeld mit Wert + Fokus/Caret wiederherstellen (render() baut neu)
  const searchInput = $('#list-search');
  searchInput.value = listSearch;
  let caret = null;
  searchInput.oninput = () => {
    listSearch = searchInput.value;
    caret = searchInput.selectionStart;
    render();
    const inp = $('#list-search');
    if (inp) { inp.focus(); inp.setSelectionRange(caret, caret); }
  };
  searchInput.onkeydown = (e) => { if (e.key === 'Escape') { listSearch = ''; render(); } };
  const clearBtn = $('#search-clear');
  if (clearBtn) clearBtn.onclick = () => { listSearch = ''; render(); };

  buildSortPills($('#sort-pills'), 'overview', (field, dir) => {
    setSort('overview', field, dir);
    render();
  });
  renderTagFilter(main, tagCounts, listCounts);
  const vt = $('#view-toggle');
  for (const b of vt.querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.mode === overviewMode);
    b.onclick = () => {
      if (overviewMode === b.dataset.mode) return;
      overviewMode = b.dataset.mode;
      try { localStorage.setItem('overviewMode', overviewMode); } catch { /* egal */ }
      render();
    };
  }

  if (overviewMode === 'list') {
    const listEl = $('#task-list');
    if (!tasks.length) { main.querySelector('.empty').style.display = ''; return; }
    for (const t of tasks) listEl.appendChild(taskRow(t));
    return;
  }

  const board = $('#kanban');
  board.addEventListener('scroll', hideKtTip, true);
  for (const colId of KANBAN_COLS) {
    const meta = LISTS.find((l) => l.id === colId);
    const colTasks = tasks.filter((t) => t.list === colId);
    const col = document.createElement('div');
    col.className = 'kcol drop-target';
    col.dataset.list = colId;
    col.innerHTML = `<h3><span>${iconSvg(meta.icon, `icon-${meta.color} section-icon`)}${meta.name}</span><span class="kcount">${colTasks.length}</span></h3><div class="kcards"></div>`;
    const cards = col.querySelector('.kcards');
    if (!colTasks.length) cards.innerHTML = '<div class="kempty">— leer —</div>';
    for (const t of colTasks) {
      const card = document.createElement('div');
      card.className = 'kcard';
      const prio = `<span class="prio ${prioClass(t.priority)}">P${t.priority || 5}</span>`;
      const tags = (t.tags || []).map((g) => `<span class="tag">${g}</span>`).join('');
      let extra = '';
      if (t.waitingFor) extra += ` · wartet auf ${t.waitingFor}`;
      if (t.due) extra += ` · fällig ${fmtDate(t.due)}`;
      card.innerHTML = `<div class="kt"></div><div class="kbadges">${prio}${tags}${subBadge(t)}</div><div class="kmeta">${extra}</div>`;
      card.querySelector('.kt').textContent = t.title;
      const ktEl = card.querySelector('.kt');
      card.addEventListener('mouseenter', () => {
        hideKtTip();
        if (ktEl.scrollHeight > ktEl.clientHeight + 1) {
          ktTipTimer = setTimeout(() => showKtTip(ktEl, t.title), 550);
        }
      });
      card.addEventListener('mouseleave', hideKtTip);
      card.addEventListener('mousedown', hideKtTip);
      card.onclick = () => {
        if (suppressNextClick) { suppressNextClick = false; return; }
        openTask(t.id);
      };
      makeDraggable(card, t);
      cards.appendChild(card);
    }
    board.appendChild(col);
  }
}

/* ---------- Akzentfarbe ---------- */
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)];
}
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
function mixHex(a, b, t) { // t = Anteil von b (0..1)
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}
function hexToRgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
function effectiveAccent() {
  const v = getComputedStyle(document.body).getPropertyValue('--accent').trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : '#4a7dff';
}
// Setzt die Akzentfarbe; `base` = hex oder null (Standard des Themes).
// Wichtig: auf <body> setzen, da `body.dark` eigene --accent-Werte definiert
// und Inline-Styles dort diese Überschreiben (auf <html> würden sie verdeckt).
function applyAccent(base) {
  const html = document.documentElement;
  const body = document.body;
  for (const el of [html, body]) {
    el.style.removeProperty('--accent');
    el.style.removeProperty('--accent-dark');
    el.style.removeProperty('--accent-ring');
  }
  if (!base) return;
  const dark = body.classList.contains('dark');
  const accent = dark ? mixHex(base, '#ffffff', 0.16) : base;
  const accentDark = dark ? mixHex(base, '#000000', 0.08) : mixHex(base, '#000000', 0.22);
  body.style.setProperty('--accent', accent);
  body.style.setProperty('--accent-dark', accentDark);
  body.style.setProperty('--accent-ring', hexToRgba(accent, 0.18));
}
let prefSyncTimer = null;
function syncPreference(patch) {
  if (!currentUser) return;
  clearTimeout(prefSyncTimer);
  prefSyncTimer = setTimeout(() => {
    window.api.updatePreferences(patch)
      .then((res) => { if (res && res.user) currentUser = res.user; })
      .catch((e) => console.error('[prefs]', e));
  }, 150);
}

function setAccent(hex) {
  if (hex) localStorage.setItem('accent', hex);
  else localStorage.removeItem('accent');
  applyAccent(hex || null);
  syncPreference({ accent: hex || '' });
}

function applyTheme(dark, { persist = true, sync = true } = {}) {
  document.body.classList.toggle('dark', dark);
  const btn = $('#theme-btn');
  if (btn) {
    btn.innerHTML = `${iconSvg(dark ? 'sun' : 'moon', 'icon-theme button-icon')}${dark ? tr('Hell') : tr('Dark')}`;
    btn.title = tr('Hell/Dunkel umschalten');
  }
  if (persist) {
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* ignore */ }
  }
  // Keep the stored accent color adapted to the current theme.
  applyAccent(localStorage.getItem('accent') || null);
  if (/Windows/.test(navigator.userAgent) && window.api.setTitleBarOverlay) {
    window.api.setTitleBarOverlay({
      color: dark ? '#1a1c22' : '#f4f2ee',
      symbolColor: dark ? '#d7dade' : '#2c2f36',
      height: 34,
    }).catch(() => {});
  }
  if (sync) syncPreference({ theme: dark ? 'dark' : 'light' });
}

function applyStaticI18n() {
  const newBtn = $('#new-task-btn');
  if (newBtn) {
    newBtn.textContent = tr('Neue Aufgabe');
    newBtn.title = tr('Neue Aufgabe anlegen (direkt auf der Aufgabenseite)');
  }
  applyTheme(document.body.classList.contains('dark'), { persist: false, sync: false });
}

/** Applies server-synced user preferences after login/session bootstrap. */
function applyUserPreferences(user) {
  if (!user) return;
  if (user.locale) i18n.setLocale(user.locale);
  // Empty server values mean "no explicit choice" -> keep the local preference.
  const dark = user.theme ? user.theme === 'dark' : localStorage.getItem('theme') === 'dark';
  applyTheme(dark, { sync: false });
  if (user.accent) {
    try { localStorage.setItem('accent', user.accent); } catch { /* ignore */ }
    applyAccent(user.accent);
  } else {
    applyAccent(localStorage.getItem('accent') || null);
  }
}

/* ---------- Auth & Konto ---------- */
function renderAccountBar() {
  const bar = $('#account-bar');
  if (!bar) return;
  if (!currentUser) {
    bar.innerHTML = '';
    return;
  }
  bar.innerHTML = '';
  const name = document.createElement('span');
  name.className = 'acc-user';
  name.innerHTML = `${iconSvg('user-round', 'icon-account')}<span class="acc-user-label"></span>`;
  name.querySelector('.acc-user-label').textContent = currentUser.display_name || currentUser.username;
  name.title = '@' + currentUser.username;
  const btn = document.createElement('button');
  btn.className = 'acc-btn';
  btn.textContent = tr('Konto');
  btn.dataset.testid = 'account-btn';
  btn.onclick = openAccountModal;

  // Kleine Akzentfarbe-Auswahl direkt neben „Konto“
  const color = document.createElement('input');
  color.type = 'color';
  color.className = 'acc-color';
  color.value = localStorage.getItem('accent') || effectiveAccent();
  color.title = tr('Akzentfarbe wählen');
  color.setAttribute('aria-label', tr('Akzentfarbe'));
  color.addEventListener('input', () => setAccent(color.value));
  color.addEventListener('change', () => setAccent(color.value));

  bar.append(name, color, btn);
}

function showAuthGate(needsSetup) {
  return new Promise((resolve) => {
    document.querySelector('.auth-backdrop')?.remove();
    const bd = document.createElement('div');
    bd.className = 'auth-backdrop';
    bd.innerHTML = `
      <form class="auth-card">
        <h2>${needsSetup ? tr('Ersteinrichtung') : tr('Anmeldung')}</h2>
        <div class="auth-sub">${needsSetup
          ? tr('Ersten Benutzer für diese myTODOs-Instanz anlegen.')
          : tr('Bitte mit deinem Konto anmelden.')}</div>
        <label>${tr('Benutzername')}
          <input id="auth-user" autocomplete="username" required />
        </label>
        ${needsSetup ? `<label>${tr('Anzeigename (optional)')}<input id="auth-display" /></label>` : ''}
        <label>${tr('Passwort')}
          <input id="auth-pass" type="password" autocomplete="${needsSetup ? 'new-password' : 'current-password'}" required />
        </label>
        <div class="auth-err" id="auth-err"></div>
        <button type="submit" class="auth-submit">${needsSetup ? tr('Benutzer anlegen & starten') : tr('Anmelden')}</button>
      </form>
    `;
    document.body.appendChild(bd);
    const form = bd.querySelector('form');
    const errEl = bd.querySelector('#auth-err');
    const userInp = bd.querySelector('#auth-user');
    userInp.focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      errEl.textContent = '';
      const username = userInp.value.trim();
      const password = bd.querySelector('#auth-pass').value;
      const displayName = bd.querySelector('#auth-display')?.value.trim() || username;
      try {
        const res = needsSetup
          ? await window.api.setupFirstUser(username, password, displayName)
          : await window.api.login(username, password);
        currentUser = res.user;
        applyUserPreferences(currentUser);
        bd.remove();
        resolve(currentUser);
      } catch (err) {
        errEl.textContent = i18n.errorMessage(err) || tr('Anmeldung fehlgeschlagen');
      }
    };
  });
}

async function openAccountModal() {
  document.querySelector('.account-backdrop')?.remove();
  const bd = document.createElement('div');
  bd.className = 'confirm-backdrop account-backdrop';
  bd.innerHTML = `
    <div class="account-box">
      <div class="account-head">
        <h3>${tr('Konto & MCP-Tokens ({user})', { user: currentUser?.username || '' })}</h3>
        <button class="acc-close" title="Schließen">✕</button>
      </div>
      <div class="acc-section">
        <h4>${tr('MCP / API-Tokens')}</h4>
        <div class="acc-token-create">
          <input id="tok-label" placeholder="${tr('Label (z. B. Arbeits-Laptop)')}" />
          <button id="tok-add">${tr('Token erzeugen')}</button>
        </div>
        <div id="tok-created" class="tok-created" style="display:none"></div>
        <div id="tok-list" class="tok-list">${tr('Lade…')}</div>
      </div>
      <div class="acc-section">
        <h4>${tr('Passwort ändern')}</h4>
        <div class="acc-pw-row">
          <input id="pw-old" type="password" placeholder="${tr('Aktuelles Passwort')}" />
          <input id="pw-new" type="password" placeholder="${tr('Neues Passwort (min. 4 Zeichen)')}" />
          <button id="pw-save">${tr('Speichern')}</button>
        </div>
        <div id="pw-msg" class="acc-msg"></div>
      </div>
      <div class="acc-section">
        <h4>${tr('Sprache')}</h4>
        <select id="acc-locale" data-testid="locale-select" class="acc-locale">
          ${i18n.availableLocales().map((l) => `<option value="${l.id}"${l.id === i18n.getLocale() ? ' selected' : ''}>${l.label}</option>`).join('')}
        </select>
      </div>
      <div class="acc-actions">
        ${window.api.hasElectronBridge?.() ? `<button id="acc-server">${tr('Server-URL ändern')}</button>` : ''}
        <button id="acc-logout" class="danger">${tr('Abmelden')}</button>
      </div>
    </div>
  `;
  document.body.appendChild(bd);
  const close = () => bd.remove();
  bd.querySelector('.acc-close').onclick = close;
  bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });

  const loadTokens = async () => {
    const listEl = bd.querySelector('#tok-list');
    try {
      const { tokens } = await window.api.listTokens();
      if (!tokens.length) { listEl.innerHTML = `<div class="c-empty">${tr('Noch keine Tokens vorhanden')}</div>`; return; }
      listEl.innerHTML = '';
      for (const tok of tokens) {
        const row = document.createElement('div');
        row.className = 'tok-row';
        const info = document.createElement('span');
        info.className = 'tok-info';
        info.textContent = `${tok.label || 'Token'} · ${fmtTime(tok.createdAt)}${tok.lastUsedAt ? ` · ${tr('zuletzt')} ` + fmtTime(tok.lastUsedAt) : ''}`;
        const del = document.createElement('button');
        del.className = 'mini-x';
        del.textContent = '✕';
        del.title = tr('Token widerrufen');
        del.onclick = async () => { await window.api.deleteToken(tok.id); loadTokens(); };
        row.append(info, del);
        listEl.appendChild(row);
      }
    } catch (err) {
      listEl.textContent = i18n.errorMessage(err);
    }
  };
  loadTokens();

  bd.querySelector('#tok-add').onclick = async () => {
    const label = bd.querySelector('#tok-label').value.trim() || 'MCP';
    const created = await window.api.createToken(label);
    bd.querySelector('#tok-label').value = '';
    const box = bd.querySelector('#tok-created');
    box.style.display = '';
    box.innerHTML = '';
    const txt = document.createElement('code');
    txt.textContent = created.token;
    const cp = document.createElement('button');
    cp.textContent = tr('Kopieren');
    cp.onclick = () => { navigator.clipboard?.writeText(created.token); cp.textContent = tr('Kopiert ✓'); };
    const hint = document.createElement('div');
    hint.className = 'tok-hint';
    hint.textContent = tr('Nur jetzt sichtbar — als MYTODOS_API_TOKEN für mcp-server.js verwenden.');
    box.append(txt, cp, hint);
    loadTokens();
  };

  bd.querySelector('#pw-save').onclick = async () => {
    const msg = bd.querySelector('#pw-msg');
    msg.textContent = '';
    try {
      await window.api.changePassword(bd.querySelector('#pw-old').value, bd.querySelector('#pw-new').value);
      bd.querySelector('#pw-old').value = '';
      bd.querySelector('#pw-new').value = '';
      msg.textContent = tr('Passwort geändert ✓');
    } catch (err) {
      msg.textContent = i18n.errorMessage(err);
    }
  };

  bd.querySelector('#acc-locale').onchange = async (e) => {
    const locale = e.target.value;
    i18n.setLocale(locale);
    try {
      const res = await window.api.updatePreferences({ locale });
      if (res && res.user) currentUser = res.user;
    } catch (err) {
      console.error('[prefs]', err);
    }
    close();
    renderAccountBar();
    render();
  };

  bd.querySelector('#acc-server')?.addEventListener('click', () => {
    close();
    window.api.configureServer?.();
  });

  bd.querySelector('#acc-logout').onclick = async () => {
    flushMutations();
    await window.api.logout();
    currentUser = null;
    data = { tasks: [], days: {}, tags: [] };
    overlay = null;
    close();
    renderAccountBar();
    render();
    await showAuthGate(false);
    await loadAllData();
    window.api.connectEvents();
    renderAccountBar();
    render();
  };
}

async function loadAllData() {
  data = JSON.parse(await window.api.load());
  if (!data.days) data.days = {};
  if (!data.tags) data.tags = [];
  for (const t of data.tasks) registerTags(t.tags);
  for (const t of data.tasks) {
    if (t.working) {
      t.prevList = t.list === 'working' ? (t.prevList || 'backlog') : t.list;
      t.list = 'working';
      delete t.working;
    }
    if (t.done && t.list !== 'done') {
      t.prevList = t.list;
      t.list = 'done';
    }
  }
}

/* ---------- Start ---------- */
(async function init() {
  $('#new-task-btn')?.addEventListener('click', newTask);
  // Windows: Titelleiste ausgeblendet -> echte Ziehleiste am oberen Rand einfügen
  if (/Windows/.test(navigator.userAgent)) {
    document.body.classList.add('win');
    const strip = document.createElement('div');
    strip.id = 'drag-strip';
    document.body.appendChild(strip);
  }

  i18n.onChange(() => { applyStaticI18n(); renderAccountBar(); render(); });
  applyTheme(localStorage.getItem('theme') === 'dark', { sync: false });
  applyStaticI18n();
  $('#theme-btn').onclick = () => applyTheme(!document.body.classList.contains('dark'));

  // Esc schließt Overlay bzw. das Filter-Popover
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (overlay) {
      if (overlay.sub) { overlay.sub = null; renderOverlay(); } else closeOverlay();
    } else if (filterPanelOpen) {
      filterPanelOpen = false;
      const pop = document.querySelector('#filter-pop');
      const btn = document.querySelector('#filter-btn');
      if (pop) pop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  });

  // Klick außerhalb schließt Filter-Popover und „Mehr“-Sortiermenü
  document.addEventListener('click', (e) => {
    if (!document.contains(e.target)) return; // Klick aus bereits neu gerendertem DOM
    const filterWrap = document.querySelector('.filter-wrap');
    if (filterPanelOpen && filterWrap && !filterWrap.contains(e.target)) {
      filterPanelOpen = false;
      const pop = document.querySelector('#filter-pop');
      const btn = document.querySelector('#filter-btn');
      if (pop) pop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    for (const menu of document.querySelectorAll('.pill-menu')) {
      if (menu.hidden) continue;
      const wrap = menu.parentElement;
      if (wrap && !wrap.contains(e.target)) {
        menu.hidden = true;
        wrap.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', 'false');
      }
    }
  });

  // Session prüfen / Login
  const sess = await window.api.getSession();
  if (sess.authenticated) {
    currentUser = sess.user;
    applyUserPreferences(currentUser);
  } else {
    render();
    await showAuthGate(!!sess.needsSetup);
  }

  renderAccountBar();
  await loadAllData();
  window.api.connectEvents();

  let authPromptOpen = false;
  window.addEventListener('mytodos:auth-required', async () => {
    if (authPromptOpen) return;
    authPromptOpen = true;
    window.api.disconnectEvents();
    currentUser = null;
    renderAccountBar();
    await showAuthGate(false);
    authPromptOpen = false;
    renderAccountBar();
    await loadAllData();
    window.api.connectEvents();
    render();
  });

  // Externe Änderungen (MCP-Server, anderes Browserfenster) live übernehmen
  window.api.onDataChanged(async () => {
    await loadAllData();
    render();
  });

  render();
})();
