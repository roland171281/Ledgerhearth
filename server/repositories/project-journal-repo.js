'use strict';

const { ERROR_CODES, HttpError } = require('../errors');
const { uid } = require('../domain');
const { parseJsonCol } = require('../services/history-service');

const PROJECT_COALESCE_MS = 45 * 1000;
const COALESCE_FIELDS = new Set(['name', 'color', 'icon', 'description', 'sortOrder']);
const PROJECT_SCALAR_KEYS = ['name', 'color', 'icon', 'description', 'status', 'sortOrder', 'completedAt', 'archivedAt'];

/** Project comments and a lightweight project change history. */
function createProjectJournalRepo(db) {
  function projectSnapshot(project) {
    if (!project) return null;
    const snap = {
      name: project.name || '',
      color: project.color || '',
      icon: project.icon || '',
      description: project.description || '',
      status: project.status || 'active',
      sortOrder: Number(project.sortOrder) || 0,
      completedAt: project.completedAt || null,
      archivedAt: project.archivedAt || null,
    };
    // Page metadata only (id + title); contents would bloat the history.
    // Undefined keeps snapshots of projects without a pages query untouched.
    if (project.pages !== undefined) {
      snap.pages = (project.pages || []).map((p) => ({ id: p.id, title: p.title || '' }));
    }
    return snap;
  }

  function diffProjects(oldSnap, newSnap) {
    const changes = {};
    if (!oldSnap || !newSnap) return changes;
    for (const key of PROJECT_SCALAR_KEYS) {
      const a = oldSnap[key] ?? null;
      const b = newSnap[key] ?? null;
      if (a !== b) changes[key] = { old: a, new: b };
    }
    if (oldSnap.pages !== undefined || newSnap.pages !== undefined) {
      const a = oldSnap.pages ?? null;
      const b = newSnap.pages ?? null;
      if (JSON.stringify(a) !== JSON.stringify(b)) changes.pages = { old: a, new: b };
    }
    return changes;
  }

  function coalescable(changes) {
    const keys = Object.keys(changes);
    return keys.length > 0 && keys.every((k) => COALESCE_FIELDS.has(k));
  }

  async function recordProjectHistoryTx(tx, {
    userId, projectId, actor = 'system', action, oldSnap = null, newSnap = null,
  }) {
    let changes;
    if (action === 'create') {
      changes = { created: { old: null, new: (newSnap && newSnap.name) || '' } };
    } else if (action === 'delete') {
      changes = { deleted: { old: (oldSnap && oldSnap.name) || '', new: null } };
    } else {
      changes = diffProjects(oldSnap, newSnap);
      if (!Object.keys(changes).length) return;
    }

    const now = new Date().toISOString();
    const latestR = await tx.query(
      `SELECT id, rev, changed_at, actor, action, changes
       FROM project_history WHERE user_id = $1 AND project_id = $2 ORDER BY rev DESC LIMIT 1`,
      [userId, projectId]
    );
    const latest = latestR.rows[0];

    if (latest && action === 'update' && latest.action === 'update' &&
        latest.actor === actor && (Date.now() - Date.parse(latest.changed_at)) <= PROJECT_COALESCE_MS) {
      const prev = parseJsonCol(latest.changes);
      if (coalescable(prev) && coalescable(changes)) {
        const merged = { ...prev };
        for (const [key, delta] of Object.entries(changes)) {
          merged[key] = merged[key] ? { old: merged[key].old, new: delta.new } : delta;
          if (JSON.stringify(merged[key].old) === JSON.stringify(merged[key].new)) delete merged[key];
        }
        if (!Object.keys(merged).length) {
          await tx.query('DELETE FROM project_history WHERE id = $1', [latest.id]);
          return;
        }
        await tx.query(
          'UPDATE project_history SET changed_at = $1, changes = $2::jsonb WHERE id = $3',
          [now, JSON.stringify(merged), latest.id]
        );
        return;
      }
    }

    const nextRev = latest ? Number(latest.rev) + 1 : 1;
    await tx.query(
      `INSERT INTO project_history (id, user_id, project_id, rev, changed_at, actor, action, changes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [uid('ph'), userId, projectId, nextRev, now, String(actor || 'system'), action, JSON.stringify(changes)]
    );
  }

  async function getProjectHistory(userId, projectId) {
    const r = await db.query(
      `SELECT id, project_id, rev, changed_at, actor, action, changes
       FROM project_history
       WHERE project_id = $1
       ORDER BY rev DESC`,
      [projectId]
    );
    return r.rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      rev: Number(row.rev),
      changedAt: row.changed_at,
      actor: row.actor,
      action: row.action,
      changes: parseJsonCol(row.changes),
    }));
  }

  async function listProjectComments(userId) {
    const r = await db.query(
      'SELECT id, project_id, text, created_at FROM project_comments WHERE user_id = $1 ORDER BY created_at ASC, id ASC',
      [userId]
    );
    return r.rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      text: row.text,
      createdAt: row.created_at,
    }));
  }

  async function addProjectComment(userId, projectId, input = {}) {
    const text = String(input.text || '').trim();
    if (!text) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Leerer Kommentar');
    const p = await db.query(
      `SELECT pm.role FROM projects p JOIN project_members pm
       ON pm.project_id = p.id AND pm.user_id = $2 WHERE p.id = $1`,
      [projectId, userId]
    );
    if (!p.rows.length || !['owner', 'editor'].includes(p.rows[0].role)) return null;
    const id = input.id ? String(input.id) : uid('pc');
    const createdAt = input.createdAt || new Date().toISOString();
    await db.query(
      'INSERT INTO project_comments (id, project_id, user_id, text, created_at) VALUES ($1, $2, $3, $4, $5)',
      [id, projectId, userId, text, createdAt]
    );
    return { id, projectId, text, createdAt };
  }

  async function updateProjectComment(userId, commentId, input = {}) {
    const text = String(input.text || '').trim();
    if (!text) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Leerer Kommentar');
    const r = await db.query(
      `UPDATE project_comments SET text = $1
       WHERE id = $2 AND user_id = $3
       RETURNING id, project_id, text, created_at`,
      [text, commentId, userId]
    );
    if (!r.rows.length) return null;
    const row = r.rows[0];
    return { id: row.id, projectId: row.project_id, text: row.text, createdAt: row.created_at };
  }

  async function deleteProjectComment(userId, commentId) {
    const r = await db.query('DELETE FROM project_comments WHERE id = $1 AND user_id = $2', [commentId, userId]);
    return r.rowCount > 0;
  }

  return {
    projectSnapshot,
    recordProjectHistoryTx,
    getProjectHistory,
    listProjectComments,
    addProjectComment,
    updateProjectComment,
    deleteProjectComment,
  };
}

module.exports = { createProjectJournalRepo };
