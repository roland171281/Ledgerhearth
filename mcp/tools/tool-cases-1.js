'use strict';

/** MCP tool handler cases (tool-cases-1). */

const { LISTS, LIST_NAMES, todayStr, localDateStr, normTags, api: defaultApi } = require('../client');
const { normalizeDoc, htmlToDoc, docToHtml, markdownToDoc, docToMarkdown } = require('../../server/services/documents');

const { taskLine, selectToday } = require('./helpers');

async function handle_tool_cases_1(name, api, args, out) {
  switch (name) {
    case 'get_today': {
      const d = await api('GET', '/api/state');
      const groups = selectToday(d.tasks || [], todayStr());
      return out(JSON.stringify({ date: todayStr(), ...groups }, null, 2));
    }

    case 'update_comment': {
      const text = String(args.text || '').trim();
      if (!text) throw new Error('Leerer Kommentar');
      const c = await api('PATCH', `/api/comments/${encodeURIComponent(args.id)}`, { text });
      return out('Kommentar aktualisiert: ' + c.text);
    }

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
      // Priority scale is 1 (critical) .. 5 (low); missing/legacy defaults to 5.
      tasks.sort((a, b) => (a.priority || 5) - (b.priority || 5) || a.createdAt.localeCompare(b.createdAt));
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
      if (args.note !== undefined) {
        patch.note = String(args.note);
        patch.notePreservationToken = cur.notePreservationToken;
      }
      if (args.due !== undefined) patch.due = String(args.due);
      if (args.waiting_for !== undefined) patch.waitingFor = String(args.waiting_for);
      if (args.done !== undefined) {
        patch.done = !!args.done;
        patch.completedAt = patch.done ? new Date().toISOString() : null;
      }
      const t = await api('PATCH', `/api/tasks/${encodeURIComponent(args.id)}`, patch);
      return out('Changed: ' + taskLine(t));
    }

    case 'add_subtask': {
      const title = String(args.title || '').trim();
      if (!title) throw new Error('Leerer Titel');
      await api('POST', `/api/tasks/${encodeURIComponent(args.id)}/subtasks`, {
        title,
        note: String(args.note || ''),
      });
      const t = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      return out(`Subtask "${title}" added (${(t.subtasks || []).length} total).`);
    }

    case 'set_subtask': {
      const currentTask = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      const currentSubtask = (currentTask.subtasks || []).find((item) => item.id === args.subtask_id);
      const patch = {};
      if (args.done !== undefined) patch.done = !!args.done;
      if (args.title !== undefined) patch.title = String(args.title).trim();
      if (args.note !== undefined) {
        patch.note = String(args.note);
        patch.notePreservationToken = currentSubtask?.notePreservationToken;
      }
      const s = await api('PATCH', `/api/subtasks/${encodeURIComponent(args.subtask_id)}`, patch);
      return out(`Unteraufgabe "${s.title}": ${s.done ? 'erledigt' : 'offen'}${args.title !== undefined || args.note !== undefined ? ' (aktualisiert)' : ''}.`);
    }

    case 'delete_subtask': {
      await api('DELETE', `/api/subtasks/${encodeURIComponent(args.subtask_id)}`);
      return out('Subtask deleted.');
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
      return out('Deleted: ' + (t.title || t.id));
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
    default:
      return null;
  }
}

module.exports = { handle_tool_cases_1 };
