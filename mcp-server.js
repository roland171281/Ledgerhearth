#!/usr/bin/env node
/**
 * myTODOs MCP-Server (stdio -> REST API)
 * --------------------------------------
 * Ermöglicht KI-Agents (Claude Desktop, Orca, Cursor, …) den Zugriff auf die
 * zentrale myTODOs-Instanz über HTTPS/HTTP + Bearer-Token.
 *
 * Konfiguration (z.B. mcp.json):
 *   {
 *     "mcpServers": {
 *       "mytodos": {
 *         "command": "node",
 *         "args": ["<PFAD>/mcp-server.js"],
 *         "env": {
 *           "MYTODOS_API_URL": "http://127.0.0.1:3000",
 *           "MYTODOS_API_TOKEN": "mtd_..."
 *         }
 *       }
 *     }
 *   }
 *
 * Keine Abhängigkeiten — nur Node.js (>= 18).
 */
'use strict';

const API_URL = String(process.env.MYTODOS_API_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const API_TOKEN = String(process.env.MYTODOS_API_TOKEN || '').trim();

const LISTS = ['inbox', 'working', 'backlog', 'waiting', 'done'];
const LIST_NAMES = { inbox: 'INBOX', working: 'WORKING ON', backlog: 'BACKLOG', waiting: 'WAITING', done: 'DONE' };

const todayStr = () => localDateStr(new Date());
function localDateStr(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function normTags(tags) {
  if (!tags) return [];
  const arr = Array.isArray(tags) ? tags : String(tags).split(',');
  return arr.map((s) => s.trim()).filter(Boolean);
}

async function api(method, path, body) {
  if (!API_TOKEN) {
    throw new Error('MYTODOS_API_TOKEN ist nicht gesetzt (Token in der App unter "Konto" erzeugen).');
  }
  const headers = { Authorization: `Bearer ${API_TOKEN}` };
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(API_URL + path, { method, headers, body: payload });
  const text = await res.text();
  let json = {};
  if (text) {
    try { json = JSON.parse(text); } catch { json = { error: text }; }
  }
  if (!res.ok) {
    throw new Error(json.error || `API-Fehler HTTP ${res.status}`);
  }
  return json;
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
    description: 'Unteraufgaben einer Aufgabe auflisten.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Aufgaben-ID' } }, required: ['id'] },
  },
  {
    name: 'create_task',
    description: 'Neue Aufgabe anlegen.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        list: { type: 'string', enum: LISTS, description: 'Standard: inbox' },
        tags: { type: 'array', items: { type: 'string' } },
        priority: { type: 'number', description: '1 (kritisch) bis 5 (niedrig), Standard 5' },
        note: { type: 'string', description: 'Beschreibung (HTML)' },
        due: { type: 'string', description: 'Fälligkeitsdatum YYYY-MM-DD' },
        waiting_for: { type: 'string', description: 'Person/Firma bei Liste waiting' },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'Aufgabe ändern (nur übergebene Felder werden geändert).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        list: { type: 'string', enum: LISTS },
        tags: { type: 'array', items: { type: 'string' } },
        priority: { type: 'number' },
        note: { type: 'string' },
        due: { type: 'string' },
        waiting_for: { type: 'string' },
        done: { type: 'boolean' },
      },
      required: ['id'],
    },
  },
  {
    name: 'delete_task',
    description: 'Aufgabe löschen.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'start_work',
    description: 'Aufgabe nach WORKING ON schieben (merkt Herkunft) und heutigen Arbeitstag setzen.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'stop_work',
    description: 'Aufgabe aus WORKING ON zurück in ihre Herkunftsliste schieben.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'log_work',
    description: 'Arbeitstag (Standard: heute) und optional gearbeitete Stunden für eine Aufgabe setzen oder entfernen.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD (Standard: heute)' },
        hours: { type: 'number', description: 'Geleistete Stunden an diesem Tag (z.B. 1.5; 0 = löschen)' },
        remove: { type: 'boolean', description: 'true = Tag entfernen' },
      },
      required: ['id'],
    },
  },
  {
    name: 'add_comment',
    description: 'Kommentar zu einer Aufgabe hinzufügen (erscheint mit Datum/Uhrzeit im Aufgaben-Journal).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Aufgaben-ID' },
        text: { type: 'string' },
      },
      required: ['id', 'text'],
    },
  },
  {
    name: 'delete_comment',
    description: 'Kommentar einer Aufgabe löschen.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Aufgaben-ID' },
        comment_id: { type: 'string' },
      },
      required: ['id', 'comment_id'],
    },
  },
  {
    name: 'log_extra',
    description: 'Sonstige Arbeit ohne Task für einen Tag erfassen (z.B. "SCRUM RETRO", 1 h).',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD (Standard: heute)' },
        title: { type: 'string' },
        hours: { type: 'number', description: 'Stunden (Standard: 0)' },
      },
      required: ['title'],
    },
  },
  {
    name: 'list_tags',
    description: 'Alle bekannten Tags aus der Tag-Registry mit Nutzungszähler auflisten.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_days',
    description: 'Tagebuch-Übersicht der letzten N Tage (erledigte/bearbeitete Aufgaben, Stunden, Notiz-Hinweis).',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'number', description: 'Anzahl Tage (Standard: 10)' } },
    },
  },
  {
    name: 'get_day',
    description: 'Tagesbericht (erledigt, gearbeitet, Sonstiges, Notizen, Kommentare) für ein Datum lesen.',
    inputSchema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'YYYY-MM-DD (Standard: heute)' } },
    },
  },
  {
    name: 'set_day_notes',
    description: 'Tagebuch-Notizen (HTML) für ein Datum setzen.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD (Standard: heute)' },
        html: { type: 'string' },
      },
      required: ['html'],
    },
  },
  {
    name: 'get_task_history',
    description: 'Änderungshistorie (Revisionen, Feld-Diffs, alte Stände) einer Aufgabe abrufen.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'restore_task',
    description: 'Aufgabe auf eine frühere Revision wiederherstellen (funktioniert auch für gelöschte Aufgaben).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        rev: { type: 'number', description: 'Revisionsnummer (ohne Angabe: letzte Revision)' },
      },
      required: ['id'],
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

async function handleToolCall(name, args) {
  const out = (s) => ({ content: [{ type: 'text', text: s }] });

  switch (name) {
    case 'list_tasks': {
      const d = await api('GET', '/api/state');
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
      const t = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      return out(JSON.stringify(t, null, 2));
    }

    case 'create_task': {
      const list = LISTS.includes(args.list) ? args.list : 'inbox';
      const t = await api('POST', '/api/tasks', {
        title: String(args.title || '').trim(),
        list,
        done: list === 'done',
        waitingFor: args.waiting_for || '',
        due: args.due || '',
        note: args.note || '',
        tags: normTags(args.tags),
        priority: Math.min(5, Math.max(1, Number(args.priority) || 5)),
        prevList: list === 'working' ? 'backlog' : list,
      });
      return out('Angelegt: ' + taskLine(t));
    }

    case 'update_task': {
      const cur = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      const patch = {};
      if (args.title !== undefined) patch.title = String(args.title);
      if (args.list !== undefined) {
        if (!LISTS.includes(args.list)) throw new Error('Unbekannte Liste: ' + args.list);
        if (args.list === 'working' && cur.list !== 'working') patch.prevList = cur.list;
        if (args.list !== 'working' && cur.list === 'working') patch.prevList = null;
        if (args.list === 'done') { patch.done = true; patch.completedAt = cur.completedAt || new Date().toISOString(); }
        if (args.list !== 'done' && cur.list === 'done') { patch.done = false; patch.completedAt = null; }
        patch.list = args.list;
      }
      if (args.tags !== undefined) patch.tags = normTags(args.tags);
      if (args.priority !== undefined) patch.priority = Math.min(5, Math.max(1, Number(args.priority) || 5));
      if (args.note !== undefined) patch.note = String(args.note);
      if (args.due !== undefined) patch.due = String(args.due);
      if (args.waiting_for !== undefined) patch.waitingFor = String(args.waiting_for);
      if (args.done !== undefined) {
        patch.done = !!args.done;
        patch.completedAt = patch.done ? new Date().toISOString() : null;
      }
      const t = await api('PATCH', `/api/tasks/${encodeURIComponent(args.id)}`, patch);
      return out('Geändert: ' + taskLine(t));
    }

    case 'add_subtask': {
      const title = String(args.title || '').trim();
      if (!title) throw new Error('Leerer Titel');
      await api('POST', `/api/tasks/${encodeURIComponent(args.id)}/subtasks`, {
        title,
        note: String(args.note || ''),
      });
      const t = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      return out(`Unteraufgabe "${title}" hinzugefügt (${(t.subtasks || []).length} insgesamt).`);
    }

    case 'set_subtask': {
      const patch = {};
      if (args.done !== undefined) patch.done = !!args.done;
      if (args.title !== undefined) patch.title = String(args.title).trim();
      if (args.note !== undefined) patch.note = String(args.note);
      const s = await api('PATCH', `/api/subtasks/${encodeURIComponent(args.subtask_id)}`, patch);
      return out(`Unteraufgabe "${s.title}": ${s.done ? 'erledigt' : 'offen'}${args.title !== undefined || args.note !== undefined ? ' (aktualisiert)' : ''}.`);
    }

    case 'delete_subtask': {
      await api('DELETE', `/api/subtasks/${encodeURIComponent(args.subtask_id)}`);
      return out('Unteraufgabe gelöscht.');
    }

    case 'list_subtasks': {
      const t = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      const subs = t.subtasks || [];
      if (!subs.length) return out('Keine Unteraufgaben.');
      const lines = subs.map((s) => `  [${s.done ? 'x' : ' '}] ${s.id}  ${s.title}`);
      const ndone = subs.filter((s) => s.done).length;
      return out(`Unteraufgaben (${ndone}/${subs.length} erledigt):\n${lines.join('\n')}`);
    }

    case 'list_tags': {
      const d = await api('GET', '/api/state');
      const counts = new Map((d.tags || []).map((g) => [g, 0]));
      for (const t of d.tasks || []) {
        for (const g of t.tags || []) counts.set(g, (counts.get(g) || 0) + 1);
      }
      const lines = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([g, c]) => `  #${g}  ${c}×${c === 0 ? ' (ungenutzt)' : ''}`);
      return out(`${counts.size} Tag(s):\n${lines.join('\n') || '  — keine —'}`);
    }

    case 'delete_task': {
      const t = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      await api('DELETE', `/api/tasks/${encodeURIComponent(args.id)}`);
      return out('Gelöscht: ' + (t.title || t.id));
    }

    case 'start_work': {
      const cur = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      if (cur.list !== 'working') {
        await api('PATCH', `/api/tasks/${encodeURIComponent(args.id)}`, {
          prevList: cur.list,
          list: 'working',
        });
      }
      const hrs = (cur.workHours && cur.workHours[todayStr()]) || 0;
      await api('PUT', `/api/tasks/${encodeURIComponent(args.id)}/work/${todayStr()}`, { hours: hrs });
      const t = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      return out('In Arbeit: ' + taskLine(t));
    }

    case 'stop_work': {
      const cur = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      const nextList = cur.list === 'working' ? (cur.prevList || 'backlog') : cur.list;
      const t = await api('PATCH', `/api/tasks/${encodeURIComponent(args.id)}`, { list: nextList });
      return out('Arbeit beendet: ' + taskLine(t));
    }

    case 'log_work': {
      const date = args.date || todayStr();
      if (args.remove) {
        await api('DELETE', `/api/tasks/${encodeURIComponent(args.id)}/work/${encodeURIComponent(date)}`);
      } else {
        const cur = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
        const existingHours = (cur.workHours && cur.workHours[date]) || 0;
        const hours = args.hours !== undefined ? Number(args.hours) : existingHours;
        await api('PUT', `/api/tasks/${encodeURIComponent(args.id)}/work/${encodeURIComponent(date)}`, { hours });
      }
      const t = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      const hrs = t.workHours && t.workHours[date] !== undefined ? ', ' + String(t.workHours[date]).replace('.', ',') + 'h' : '';
      return out(`Arbeitstage von "${t.title}": ${(t.workDays || []).join(', ') || '—'} (am ${date}${hrs})`);
    }

    case 'add_comment': {
      const text = String(args.text || '').trim();
      if (!text) throw new Error('Leerer Kommentar');
      await api('POST', `/api/tasks/${encodeURIComponent(args.id)}/comments`, { text });
      const t = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      return out(`Kommentar zu "${t.title}" hinzugefügt (${(t.comments || []).length} insgesamt).`);
    }

    case 'delete_comment': {
      await api('DELETE', `/api/comments/${encodeURIComponent(args.comment_id)}`);
      return out('Kommentar gelöscht.');
    }

    case 'log_extra': {
      const date = args.date || todayStr();
      const title = String(args.title || '').trim();
      if (!title) throw new Error('Leerer Titel');
      const hours = Math.max(0, Math.min(24, Number(args.hours) || 0));
      await api('POST', `/api/days/${encodeURIComponent(date)}/extras`, { title, hours });
      return out(`Erfasst: "${title}" am ${date} (${String(hours).replace('.', ',')}h).`);
    }

    case 'list_days': {
      const d = await api('GET', '/api/state');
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
      const d = await api('GET', '/api/state');
      const date = args.date || todayStr();
      const done = d.tasks.filter((t) => t.completedAt && t.completedAt.startsWith(date));
      const worked = d.tasks.filter((t) => (t.workDays || []).includes(date));
      const notes = (d.days[date] && d.days[date].notes) || '';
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
      await api('PUT', `/api/days/${encodeURIComponent(date)}/notes`, { notes: String(args.html || '') });
      return out(`Notizen für ${date} gesetzt.`);
    }

    case 'get_task_history': {
      const { history } = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}/history`);
      if (!history.length) return out('Keine Historie vorhanden.');
      const lines = history.map((h) => {
        const fields = Object.keys(h.changes || {}).join(', ');
        return `#${h.rev}  ${h.changedAt.slice(0, 16)}  [${h.actor}]  ${h.action} (${fields})`;
      });
      return out(lines.join('\n'));
    }

    case 'restore_task': {
      const t = await api('POST', `/api/tasks/${encodeURIComponent(args.id)}/restore`, { rev: args.rev });
      return out('Wiederhergestellt: ' + taskLine(t));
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

async function handleMessage(msg) {
  const { id, method, params } = msg || {};
  switch (method) {
    case 'initialize':
      reply(id, {
        protocolVersion: (params && params.protocolVersion) || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'mytodos', version: '0.2.0' },
      });
      break;
    case 'notifications/initialized':
    case 'notifications/cancelled':
      break;
    case 'ping':
      reply(id, {});
      break;
    case 'tools/list':
      reply(id, { tools: TOOLS });
      break;
    case 'tools/call':
      try {
        reply(id, await handleToolCall(params.name, params.arguments || {}));
      } catch (e) {
        reply(id, { content: [{ type: 'text', text: 'Fehler: ' + e.message }], isError: true });
      }
      break;
    default:
      if (id !== undefined) replyError(id, -32601, 'Method not found: ' + method);
  }
}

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
    handleMessage(msg).catch((e) => {
      process.stderr.write('MCP-Fehler: ' + e.message + '\n');
    });
  }
});
process.stdin.on('end', () => process.exit(0));
process.stderr.write(`myTODOs MCP-Server läuft (API: ${API_URL})\n`);
