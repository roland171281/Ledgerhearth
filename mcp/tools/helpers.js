'use strict';

/** MCP tool output formatting helpers. */

const { LIST_NAMES } = require('../client');

function taskLine(t) {
  const bits = [`[${t.id}]`, t.title || '(ohne Titel)'];
  const meta = [];
  meta.push('Liste=' + (LIST_NAMES[t.list] || t.list));
  if (t.priority) meta.push('P' + t.priority);
  if ((t.tags || []).length) meta.push('#' + t.tags.join(' #'));
  if (t.due) meta.push('due=' + t.due);
  if (t.waitingFor) meta.push('wartet auf=' + t.waitingFor);
  if (t.done) meta.push('erledigt ' + (t.completedAt || '').slice(0, 16));
  if (t.list === 'working') meta.push('Herkunft=' + (t.prevList || '?'));
  if ((t.workDays || []).length) meta.push('gearbeitet=' + t.workDays.join(','));
  if ((t.subtasks || []).length) meta.push('Unteraufgaben=' + t.subtasks.filter((s) => s.done).length + '/' + t.subtasks.length);
  return bits[0] + ' ' + bits[1] + '  (' + meta.join(' | ') + ')';
}

function selectToday(tasks, today) {
  const open = (tasks || []).filter((t) => !t.done && t.list !== 'done' && t.list !== 'someday');
  const overdue = [], dueToday = [], working = [], worked = [];
  const seen = new Set();
  for (const t of open) {
    if (t.due && t.due < today) { overdue.push(t); seen.add(t.id); }
    else if (t.due === today) { dueToday.push(t); seen.add(t.id); }
    else if (t.list === 'working') { working.push(t); seen.add(t.id); }
  }
  for (const t of open) {
    if (!seen.has(t.id) && (t.workDays || []).includes(today)) worked.push(t);
  }
  const byPriority = (a, b) => (a.priority || 5) - (b.priority || 5) ||
    (a.due || '').localeCompare(b.due || '') ||
    (a.createdAt || '').localeCompare(b.createdAt || '');
  overdue.sort(byPriority); dueToday.sort(byPriority); working.sort(byPriority); worked.sort(byPriority);
  return { overdue, dueToday, working, worked, total: overdue.length + dueToday.length + working.length + worked.length };
}

function projectLine(p) {
  const bits = [`[${p.id}] ${p.name || '(ohne Titel)'}`];
  const meta = [`role=${p.role || '?'}`, `status=${p.status || 'active'}`];
  if (p.color) meta.push('farbe=' + p.color);
  if (p.icon) meta.push('icon=' + p.icon);
  meta.push(`offen=${p.openCount ?? 0}`, `gesamt=${p.totalCount ?? 0}`);
  if (p.completedAt) meta.push('abgeschlossen');
  if (p.archivedAt) meta.push('archiviert');
  return bits[0] + '  (' + meta.join(' | ') + ')';
}

function projectMetaLines(p) {
  return [
    `Projekt: [${p.id}] ${p.name || '(ohne Titel)'}`,
    `Status: ${p.status || 'active'}${p.completedAt ? ' (abgeschlossen ' + p.completedAt + ')' : ''}${p.archivedAt ? ' (archiviert ' + p.archivedAt + ')' : ''}`,
    `Rolle: ${p.role || '?'}`,
    `Farbe: ${p.color || '—'}${p.icon ? ', Icon: ' + p.icon : ''}`,
    `Aufgaben: ${p.openCount ?? 0} offen / ${p.totalCount ?? 0} gesamt`,
    `Erstellt: ${p.createdAt || '?'} von ${p.createdBy || '?'}`,
  ];
}

module.exports = { taskLine, selectToday, projectLine, projectMetaLines };
