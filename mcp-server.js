#!/usr/bin/env node
/**
 * myTODOs MCP-Server (stdio)
 * --------------------------
 * Ermöglicht KI-Agents (Claude Desktop, Orca, …) den Zugriff auf die
 * myTODOs-Daten (data/data.json). Die Electron-App beobachtet die Datei
 * und aktualisiert ihre Oberfläche automatisch bei externen Änderungen.
 *
 * Einbindung (z.B. Claude Desktop / mcp.json):
 *   { "mcpServers": { "mytodos": { "command": "node", "args": ["<PFAD>/mcp-server.js"] } } }
 *
 * Keine Abhängigkeiten — nur Node.js.
 */
'use strict';

const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'data.json');

/* ---------- Datenzugriff ---------- */
function ensureData() {
  fs.mkdirSync(path.join(DATA_DIR, 'attachments'), { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify({ tasks: [], days: {} }, null, 2));
  }
}
function load() {
  ensureData();
  const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  if (!d.tags) d.tags = [];
  // Tag-Registry aus vorhandenen Aufgaben auffüllen (idempotent)
  for (const t of d.tasks || []) {
    for (const g of t.tags || []) {
      if (!d.tags.some((x) => x.toLowerCase() === g.toLowerCase())) d.tags.push(g);
    }
  }
  return d;
}
function registerTags(d, tags) {
  for (const g of tags || []) {
    if (!g) continue;
    if (!d.tags.some((x) => x.toLowerCase() === g.toLowerCase())) d.tags.push(g);
  }
}
function save(d) {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}
const uid = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const todayStr = () => localDateStr(new Date());
function localDateStr(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
const LISTS = ['inbox', 'working', 'backlog', 'waiting', 'done'];
const LIST_NAMES = { inbox: 'INBOX', working: 'WORKING ON', backlog: 'BACKLOG', waiting: 'WAITING', done: 'DONE' };
function normTags(tags) {
  if (!tags) return [];
  const arr = Array.isArray(tags) ? tags : String(tags).split(',');
  return arr.map((s) => s.trim()).filter(Boolean);
}

/* ---------- Tool-Definitionen ---------- */
const TOOLS = [
  {
    name: 'list_tasks',
    description: 'Aufgaben auflisten. Filterbar nach Liste (inbox/working/backlog/waiting), Tag, Textsuche (Titel+Notiz) und Status.',
    inputSchema: {
      type: 'object',
      properties: {
        list: { type: 'string', enum: LISTS, description: 'Nur diese Liste (done = erledigte)' },
        tag: { type: 'string', description: 'Nur Aufgaben mit diesem Tag' },
        search: { type: 'string', description: 'Textsuche in Titel und Notiz' },
        include_done: { type: 'boolean', description: 'Erledigte mit anzeigen (Standard: nein)' },
        limit: { type: 'number', description: 'Max. Anzahl (Standard 50)' },
      },
    },
  },
  {
    name: 'get_task',
    description: 'Eine Aufgabe komplett auslesen (inkl. Notiz-HTML, Tags, Priorität, Arbeitstage, Unteraufgaben).',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'add_subtask',
    description: 'Unteraufgabe zu einer Aufgabe hinzufügen (eine Ebene, mit eigenem Häkchen).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Aufgaben-ID' },
        title: { type: 'string' },
        note: { type: 'string', description: 'Optionale Notiz (HTML) der Unteraufgabe' },
      },
      required: ['id', 'title'],
    },
  },
  {
    name: 'set_subtask',
    description: 'Unteraufgabe abhaken/wieder öffnen oder Titel/Notiz ändern.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Aufgaben-ID' },
        subtask_id: { type: 'string' },
        done: { type: 'boolean' },
        title: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['id', 'subtask_id'],
    },
  },
  {
    name: 'delete_subtask',
    description: 'Unteraufgabe löschen.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Aufgaben-ID' },
        subtask_id: { type: 'string' },
      },
      required: ['id', 'subtask_id'],
    },
  },
  {
    name: 'list_subtasks',
    description: 'Unteraufgaben einer Aufgabe auflisten (mit done-Status).',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'create_task',
    description: 'Neue Aufgabe anlegen. Liste default inbox. Notiz darf einfachen HTML-Code enthalten (<p>, <ul><li>, <b>, <img> nicht nötig).',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        list: { type: 'string', enum: LISTS, description: 'Standard: inbox' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Liste von Tags' },
        priority: { type: 'number', minimum: 1, maximum: 10, description: '1=niedrig … 10=hoch' },
        note: { type: 'string', description: 'HTML-Inhalt der Aufgabenseite' },
        due: { type: 'string', description: 'Fälligkeitsdatum YYYY-MM-DD' },
        waiting_for: { type: 'string', description: 'Person/Firma (für WAITING)' },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'Aufgabe ändern. Nur übergebene Felder werden gesetzt. done=true setzt erledigt (mit Zeitstempel).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        list: { type: 'string', enum: LISTS },
        tags: { type: 'array', items: { type: 'string' } },
        priority: { type: 'number', minimum: 0, maximum: 10 },
        note: { type: 'string' },
        due: { type: 'string' },
        waiting_for: { type: 'string' },
        done: { type: 'boolean' },
      },
      required: ['id'],
    },
  },
  {
    name: 'list_tags',
    description: 'Alle bekannten Tags mit Nutzungszähler. Die Registry bleibt auch ohne Nutzung bestehen.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'delete_task',
    description: 'Aufgabe endgültig löschen.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'start_work',
    description: 'An einer Aufgabe arbeiten: wechselt in WORKING ON (Herkunftsliste wird gemerkt) und protokolliert heute im Diary.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'stop_work',
    description: 'Arbeit an einer Aufgabe beenden: zurück zur Herkunftsliste. Arbeitshistorie (workDays) bleibt erhalten.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'log_work',
    description: 'Arbeitstag einer Aufgabe hinzufügen oder entfernen (Diary-Verknüpfung), optional mit Stunden (Zeiterfassung).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD, Standard: heute' },
        hours: { type: 'number', description: 'Stunden an diesem Tag (0,25er-Schritte, z.B. 1.5). Nur beim Hinzufügen/SETZEN.' },
        remove: { type: 'boolean', description: 'true = Tag entfernen' },
      },
      required: ['id'],
    },
  },
  {
    name: 'add_comment',
    description: 'Kommentar zu einer Aufgabe hinzufügen (wird mit Datum/Uhrzeit gespeichert, getrennt von der Beschreibung).',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, text: { type: 'string' } },
      required: ['id', 'text'],
    },
  },
  {
    name: 'delete_comment',
    description: 'Kommentar einer Aufgabe löschen.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Aufgaben-ID' }, comment_id: { type: 'string' } },
      required: ['id', 'comment_id'],
    },
  },
  {
    name: 'log_extra',
    description: 'Arbeit ohne Task im Tagebuch eines Tages erfassen (z.B. SCRUM RETRO, Meeting, Support). Hours optional, default 0.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Datum YYYY-MM-DD (Standard: heute)' },
        title: { type: 'string', description: 'Was war es?' },
        hours: { type: 'number', minimum: 0, maximum: 24 },
      },
      required: ['title'],
    },
  },
  {
    name: 'list_days',
    description: 'Die letzten N Tage mit Aktivitätsübersicht (erledigt / daran gearbeitet / Notiz vorhanden).',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'Anzahl, Standard 10' } } },
  },
  {
    name: 'get_day',
    description: 'Ein Diary-Tag komplett: erledigte Aufgaben, daran gearbeitete Aufgaben und Tagesnotizen (HTML).',
    inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD, Standard: heute' } } },
  },
  {
    name: 'set_day_notes',
    description: 'Tagesnotizen im Diary setzen (HTML, z.B. "<p>…</p><ul><li>…</li></ul>").',
    inputSchema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'YYYY-MM-DD, Standard: heute' }, html: { type: 'string' } },
      required: ['html'],
    },
  },
];

/* ---------- Tool-Ausführung ---------- */
function taskLine(t) {
  const bits = [`[${t.id}]`, t.title || '(ohne Titel)'];
  const meta = [];
  meta.push('Liste=' + (LIST_NAMES[t.list] || t.list));
  if (t.priority) meta.push('P' + t.priority);
  if ((t.tags || []).length) meta.push('#' + t.tags.join(' #'));
  if (t.due) meta.push('fällig=' + t.due);
  if (t.waitingFor) meta.push('wartet auf=' + t.waitingFor);
  if (t.done) meta.push('erledigt ' + (t.completedAt || '').slice(0, 16));
  if (t.list === 'working') meta.push('Herkunft=' + (t.prevList || '?'));
  if ((t.workDays || []).length) meta.push('gearbeitet=' + t.workDays.join(','));
  if ((t.subtasks || []).length) meta.push('Unteraufgaben=' + t.subtasks.filter((s) => s.done).length + '/' + t.subtasks.length);
  return bits[0] + ' ' + bits[1] + '  (' + meta.join(' | ') + ')';
}

function handleToolCall(name, args) {
  const d = load();
  const findTask = (id) => d.tasks.find((t) => t.id === id);
  const out = (s) => ({ content: [{ type: 'text', text: s }] });

  switch (name) {
    case 'list_tasks': {
      let tasks = d.tasks.filter((t) => args.include_done || !t.done);
      if (args.list) tasks = tasks.filter((t) => t.list === args.list);
      if (args.tag) tasks = tasks.filter((t) => (t.tags || []).includes(args.tag));
      if (args.search) {
        const q = args.search.toLowerCase();
        tasks = tasks.filter((t) =>
          (t.title || '').toLowerCase().includes(q) ||
          (t.note || '').toLowerCase().replace(/<[^>]*>/g, ' ').includes(q));
      }
      tasks.sort((a, b) => (b.priority || 0) - (a.priority || 0) || a.createdAt.localeCompare(b.createdAt));
      const limit = args.limit || 50;
      const lines = tasks.slice(0, limit).map(taskLine);
      return out(`${tasks.length} Aufgabe(n)${tasks.length > limit ? ` (erste ${limit} angezeigt)` : ''}:\n\n${lines.join('\n') || '— keine —'}`);
    }

    case 'get_task': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      return out(JSON.stringify(t, null, 2));
    }

    case 'create_task': {
      const t = {
        id: uid(),
        title: String(args.title || '').trim(),
        list: LISTS.includes(args.list) ? args.list : 'inbox',
        done: false,
        createdAt: new Date().toISOString(),
        completedAt: null,
        waitingFor: args.waiting_for || '',
        due: args.due || '',
        note: args.note || '',
        tags: normTags(args.tags),
        priority: Math.min(10, Math.max(0, Number(args.priority) || 0)),
        prevList: (LISTS.includes(args.list) ? args.list : 'inbox') === 'working' ? 'backlog' : (LISTS.includes(args.list) ? args.list : 'inbox'),
        workDays: [],
      };
      registerTags(d, t.tags);
      d.tasks.unshift(t);
      save(d);
      return out('Angelegt: ' + taskLine(t));
    }

    case 'update_task': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      if (args.title !== undefined) t.title = String(args.title);
      if (args.list !== undefined) {
        if (!LISTS.includes(args.list)) throw new Error('Unbekannte Liste: ' + args.list);
        if (args.list === 'working' && t.list !== 'working') t.prevList = t.list;
        if (args.list !== 'working' && t.list === 'working') t.prevList = undefined;
        if (args.list === 'done') { t.done = true; t.completedAt = t.completedAt || new Date().toISOString(); }
        if (args.list !== 'done' && t.list === 'done') { t.done = false; t.completedAt = null; }
        t.list = args.list;
      }
      if (args.tags !== undefined) { t.tags = normTags(args.tags); registerTags(d, t.tags); }
      if (args.priority !== undefined) t.priority = Math.min(10, Math.max(0, Number(args.priority) || 0));
      if (args.note !== undefined) t.note = String(args.note);
      if (args.due !== undefined) t.due = String(args.due);
      if (args.waiting_for !== undefined) t.waitingFor = String(args.waiting_for);
      if (args.done !== undefined) {
        t.done = !!args.done;
        t.completedAt = t.done ? new Date().toISOString() : null;
      }
      save(d);
      return out('Geändert: ' + taskLine(t));
    }

    case 'add_subtask': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      const title = String(args.title || '').trim();
      if (!title) throw new Error('Leerer Titel');
      t.subtasks = t.subtasks || [];
      const s = { id: uid(), title, done: false, note: String(args.note || '') };
      t.subtasks.push(s);
      save(d);
      return out(`Unteraufgabe "${title}" hinzugefügt (${t.subtasks.length} insgesamt).`);
    }

    case 'set_subtask': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      const s = (t.subtasks || []).find((x) => x.id === args.subtask_id);
      if (!s) throw new Error('Unteraufgabe nicht gefunden: ' + args.subtask_id);
      if (args.done !== undefined) s.done = !!args.done;
      if (args.title !== undefined) s.title = String(args.title).trim();
      if (args.note !== undefined) s.note = String(args.note);
      save(d);
      return out(`Unteraufgabe "${s.title}": ${s.done ? 'erledigt' : 'offen'}${args.title !== undefined || args.note !== undefined ? ' ( aktualisiert)' : ''}.`);
    }

    case 'delete_subtask': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      const before = (t.subtasks || []).length;
      t.subtasks = (t.subtasks || []).filter((x) => x.id !== args.subtask_id);
      save(d);
      return out(before !== (t.subtasks || []).length ? 'Unteraufgabe gelöscht.' : 'Unteraufgabe nicht gefunden.');
    }

    case 'list_subtasks': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      const subs = t.subtasks || [];
      if (!subs.length) return out('Keine Unteraufgaben.');
      const lines = subs.map((s) => `  [${s.done ? 'x' : ' '}] ${s.id}  ${s.title}`);
      const ndone = subs.filter((s) => s.done).length;
      return out(`Unteraufgaben (${ndone}/${subs.length} erledigt):\n${lines.join('\n')}`);
    }

    case 'list_tags': {
      const counts = new Map((d.tags || []).map((g) => [g, 0]));
      for (const t of d.tasks || []) {
        for (const g of t.tags || []) counts.set(g, (counts.get(g) || 0) + 1);
      }
      const lines = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([g, c]) => `  #${g}  ${c}×${c === 0 ? ' (ungenutzt)' : ''}`);
      return out(`${counts.size} Tag(s):
${lines.join('\n') || '  — keine —'}`);
    }

    case 'delete_task': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      d.tasks = d.tasks.filter((x) => x.id !== t.id);
      save(d);
      return out('Gelöscht: ' + (t.title || t.id));
    }

    case 'start_work': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      if (t.list !== 'working') { t.prevList = t.list; t.list = 'working'; }
      t.workDays = t.workDays || [];
      if (!t.workDays.includes(todayStr())) t.workDays.push(todayStr());
      save(d);
      return out('In Arbeit: ' + taskLine(t));
    }

    case 'stop_work': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      if (t.list === 'working') t.list = t.prevList || 'backlog';
      save(d);
      return out('Arbeit beendet: ' + taskLine(t));
    }

    case 'log_work': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      const date = args.date || todayStr();
      t.workDays = t.workDays || [];
      if (args.remove) {
        t.workDays = t.workDays.filter((x) => x !== date);
        if (t.workHours) delete t.workHours[date];
      } else {
        if (!t.workDays.includes(date)) t.workDays.push(date);
        if (args.hours !== undefined) {
          t.workHours = t.workHours || {};
          const h = Math.max(0, Math.min(24, Math.round(Number(args.hours) * 4) / 4));
          if (h > 0) t.workHours[date] = h; else delete t.workHours[date];
        }
      }
      save(d);
      const hrs = t.workHours && t.workHours[date] !== undefined ? ', ' + String(t.workHours[date]).replace('.', ',') + 'h' : '';
      return out(`Arbeitstage von "${t.title}": ${t.workDays.join(', ') || '—'} (am ${date}${hrs})`);
    }

    case 'add_comment': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      const text = String(args.text || '').trim();
      if (!text) throw new Error('Leerer Kommentar');
      t.comments = t.comments || [];
      t.comments.push({ id: uid(), text, createdAt: new Date().toISOString() });
      save(d);
      return out(`Kommentar zu "${t.title}" hinzugefügt (${t.comments.length} insgesamt).`);
    }

    case 'delete_comment': {
      const t = findTask(args.id);
      if (!t) throw new Error('Aufgabe nicht gefunden: ' + args.id);
      const before = (t.comments || []).length;
      t.comments = (t.comments || []).filter((c) => c.id !== args.comment_id);
      save(d);
      return out(before !== t.comments.length ? 'Kommentar gelöscht.' : 'Kommentar nicht gefunden.');
    }

    case 'log_extra': {
      const date = args.date || todayStr();
      const title = String(args.title || '').trim();
      if (!title) throw new Error('Leerer Titel');
      d.days = d.days || {};
      d.days[date] = d.days[date] || {};
      d.days[date].extras = d.days[date].extras || [];
      const hours = Math.max(0, Math.min(24, Number(args.hours) || 0));
      d.days[date].extras.push({ id: uid(), title, hours });
      save(d);
      return out(`Erfasst: "${title}" am ${date} (${String(hours).replace('.', ',')}h).`);
    }

    case 'list_days': {
      const n = args.days || 10;
      const lines = [];
      let totalAll = 0;
      for (let i = 0; i < n; i++) {
        const dt = new Date(); dt.setDate(dt.getDate() - i);
        const date = localDateStr(dt);
        const done = d.tasks.filter((t) => t.completedAt && t.completedAt.startsWith(date));
        const worked = d.tasks.filter((t) => (t.workDays || []).includes(date));
        const extras = (d.days[date] && d.days[date].extras) || [];
        const hours = worked.reduce((s, t) => s + ((t.workHours && t.workHours[date]) || 0), 0)
          + extras.reduce((s, x) => s + (x.hours || 0), 0);
        totalAll += hours;
        const notes = (d.days[date] && d.days[date].notes || '').trim();
        const label = i === 0 ? date + ' (heute)' : date;
        lines.push(`${label}: erledigt=${done.length}, gearbeitet=${worked.length + extras.length}, stunden=${String(hours).replace('.', ',')}${notes ? ', Notiz ✓' : ''}`);
        for (const t of done) lines.push(`   ✓ ${t.title}`);
        for (const t of worked) if (!done.includes(t)) {
          const h = (t.workHours && t.workHours[date]) || 0;
          lines.push(`   🔧 ${t.title} (${String(h).replace('.', ',')}h)`);
        }
        for (const x of extras) lines.push(`   🌐 ${x.title} (${String(x.hours || 0).replace('.', ',')}h, ohne Task)`);
      }
      lines.push('', `Summe der ${n} Tage: ${String(totalAll).replace('.', ',')}h`);
      return out(lines.join('\n'));
    }

    case 'get_day': {
      const date = args.date || todayStr();
      const done = d.tasks.filter((t) => t.completedAt && t.completedAt.startsWith(date));
      const worked = d.tasks.filter((t) => (t.workDays || []).includes(date));
      const notes = (d.days[date] && d.days[date].notes) || '';
      const strip = (s) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      const comments = [];
      for (const t of d.tasks) {
        for (const c of t.comments || []) {
          if (c.createdAt.startsWith(date)) comments.push({ t, c });
        }
      }
      comments.sort((a, b) => a.c.createdAt.localeCompare(b.c.createdAt));
      const lines = [`Datum: ${date}`, '', 'ERLEDIGT:'];
      for (const t of done) lines.push(`  [${t.id}] ${t.title} (${(t.completedAt || '').slice(11, 16)})`);
      if (!done.length) lines.push('  —');
      lines.push('', 'AUFGABEN:');
      for (const t of worked) if (!done.includes(t)) lines.push(`  [${t.id}] ${t.title} (${LIST_NAMES[t.list] || t.list})`);
      if (!worked.length) lines.push('  —');
      const extras = (d.days[date] && d.days[date].extras) || [];
      lines.push('', 'SONSTIGES (ohne Task):');
      if (!extras.length) lines.push('  —');
      for (const x of extras) lines.push(`  ${String(x.hours || 0).replace('.', ',')}h  ${x.title}`);
      lines.push('', 'NOTIZEN (HTML):', notes.trim() ? notes : '(keine)');
      lines.push('', 'KOMMENTARE AN DIESEM TAG:');
      if (!comments.length) lines.push('  —');
      for (const { t, c } of comments) {
        lines.push(`  ${c.createdAt.slice(11, 16)} [${t.title}] ${c.text}`);
      }
      return out(lines.join('\n'));
    }

    case 'set_day_notes': {
      const date = args.date || todayStr();
      d.days[date] = d.days[date] || {};
      d.days[date].notes = String(args.html || '');
      save(d);
      return out(`Notizen für ${date} gesetzt.`);
    }

    default:
      throw new Error('Unbekanntes Tool: ' + name);
  }
}

/* ---------- MCP/JSON-RPC über stdio ---------- */
function reply(id, result) {
  if (id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}
function replyError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');
}

function handleMessage(msg) {
  const { id, method, params } = msg || {};
  switch (method) {
    case 'initialize':
      reply(id, {
        protocolVersion: (params && params.protocolVersion) || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'mytodos', version: '0.1.0' },
      });
      break;
    case 'notifications/initialized':
    case 'notifications/cancelled':
      break; // Notifications ohne Antwort
    case 'ping':
      reply(id, {});
      break;
    case 'tools/list':
      reply(id, { tools: TOOLS });
      break;
    case 'tools/call':
      try {
        reply(id, handleToolCall(params.name, params.arguments || {}));
      } catch (e) {
        reply(id, { content: [{ type: 'text', text: 'Fehler: ' + e.message }], isError: true });
      }
      break;
    default:
      if (id !== undefined) replyError(id, -32601, 'Method not found: ' + method);
  }
}

ensureData();
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    handleMessage(msg);
  }
});
process.stdin.on('end', () => process.exit(0));
process.stderr.write('myTODOs MCP-Server läuft (stdio)\n');
