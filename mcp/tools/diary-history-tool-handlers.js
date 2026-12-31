'use strict';

/** MCP diary, work-log, comment, and history tool handlers. */

const { LISTS, LIST_NAMES, todayStr, localDateStr, normTags, api: defaultApi } = require('../client');
const { normalizeDoc, htmlToDoc, docToHtml, markdownToDoc, docToMarkdown } = require('../../server/services/documents');

const { taskLine, selectToday } = require('./helpers');

async function handleDiaryHistoryTool(name, api, args, out) {
  switch (name) {
    case 'add_comment': {
      const text = String(args.text || '').trim();
      if (!text) throw new Error('Leerer Kommentar');
      await api('POST', `/api/tasks/${encodeURIComponent(args.id)}/comments`, { text });
      const t = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}`);
      return out(`Comment added to "${t.title}" (${(t.comments || []).length} total).`);
    }

    case 'delete_comment': {
      await api('DELETE', `/api/comments/${encodeURIComponent(args.comment_id)}`);
      return out('Comment deleted.');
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
      return out(`Notes set for ${date}.`);
    }

    case 'get_task_history': {
      const { history } = await api('GET', `/api/tasks/${encodeURIComponent(args.id)}/history`);
      if (!history.length) return out('Keine Historie vorhanden.');
      const lines = history.map((h) => {
        const fields = Object.keys(h.changes || {}).join(', ');
        return `#${h.displayRev ?? h.rev} [historyId:${h.id}]  ${h.changedAt.slice(0, 16)}  [${h.actor}]  ${h.action} (${fields})`;
      });
      return out(lines.join('\n'));
    }

    case 'restore_task': {
      const hasHistoryId = Object.hasOwn(args, 'historyId');
      const hasRev = Object.hasOwn(args, 'rev');
      if (hasHistoryId === hasRev) throw new Error('Exactly one of historyId or rev is required.');
      if ((hasHistoryId && (typeof args.historyId !== 'string' || !args.historyId.trim())) ||
          (hasRev && (!Number.isInteger(args.rev) || args.rev < 1))) {
        throw new Error('The selected historyId or rev is invalid.');
      }
      const selector = hasHistoryId ? { historyId: args.historyId } : { rev: args.rev };
      const t = await api('POST', `/api/tasks/${encodeURIComponent(args.id)}/restore`, selector);
      return out('Wiederhergestellt: ' + taskLine(t));
    }
    default:
      return null;
  }
}

module.exports = { handleDiaryHistoryTool };
