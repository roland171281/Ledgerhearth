'use strict';

/**
 * Pure helpers for the Trac-style task history:
 * snapshot diffing, coalescing rules and JSON column parsing.
 * No database access lives here (see repositories/history-repo.js).
 */

const HISTORY_COALESCE_MS = 45 * 1000;
const COALESCABLE_FIELDS = new Set(['title', 'note', 'waitingFor', 'subtasks']);

function parseJsonCol(v) {
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return {}; }
  }
  return v || {};
}

function stableSubtasks(subs) {
  return (subs || []).map((s) => ({
    id: s.id,
    title: s.title || '',
    done: !!s.done,
    note: s.note || '',
  }));
}

function isTextOnlySubtaskChange(oldSubs, newSubs) {
  const a = stableSubtasks(oldSubs);
  const b = stableSubtasks(newSubs);
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].done !== b[i].done) return false;
  }
  return true;
}

function diffSnapshots(oldSnap, newSnap) {
  const changes = {};
  if (!oldSnap || !newSnap) return changes;

  const scalarKeys = ['title', 'list', 'done', 'completedAt', 'waitingFor', 'due', 'priority', 'note', 'projectId'];
  for (const k of scalarKeys) {
    const a = oldSnap[k] ?? null;
    const b = newSnap[k] ?? null;
    if (a !== b) changes[k] = { old: a, new: b };
  }

  const oldTags = oldSnap.tags || [];
  const newTags = newSnap.tags || [];
  if (JSON.stringify(oldTags) !== JSON.stringify(newTags)) {
    changes.tags = { old: oldTags, new: newTags };
  }

  const oldSubs = stableSubtasks(oldSnap.subtasks);
  const newSubs = stableSubtasks(newSnap.subtasks);
  if (JSON.stringify(oldSubs) !== JSON.stringify(newSubs)) {
    changes.subtasks = { old: oldSubs, new: newSubs };
  }

  const oldWork = { workDays: oldSnap.workDays || [], workHours: oldSnap.workHours || {} };
  const newWork = { workDays: newSnap.workDays || [], workHours: newSnap.workHours || {} };
  if (JSON.stringify(oldWork) !== JSON.stringify(newWork)) {
    changes.work = { old: oldWork, new: newWork };
  }

  return changes;
}

function isCoalescableChangeSet(changes) {
  const keys = Object.keys(changes);
  if (!keys.length) return false;
  for (const k of keys) {
    if (!COALESCABLE_FIELDS.has(k)) return false;
    if (k === 'subtasks' && !isTextOnlySubtaskChange(changes.subtasks.old, changes.subtasks.new)) {
      return false;
    }
  }
  return true;
}

module.exports = {
  HISTORY_COALESCE_MS,
  COALESCABLE_FIELDS,
  parseJsonCol,
  stableSubtasks,
  isTextOnlySubtaskChange,
  diffSnapshots,
  isCoalescableChangeSet,
};
