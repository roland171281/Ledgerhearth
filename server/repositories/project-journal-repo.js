'use strict';

const { ERROR_CODES, HttpError } = require('../errors');
const { uid } = require('../domain');
const { parseJsonCol } = require('../services/history-service');

const PROJECT_COALESCE_MS = 45 * 1000;
const COALESCE_FIELDS = new Set(['name', 'color', 'icon', 'description', 'sortOrder']);
const PROJECT_SCALAR_KEYS = ['name', 'color', 'icon', 'description', 'status', 'sortOrder', 'completedAt', 'archivedAt'];

/**
 * Project comments and a lightweight project change history.
 * @param {object} db Transaction-capable database client.
 * @param {{policy: object}} dependencies Shared project authorization policy.
 * @returns {object} Project journal and comment methods.
 * @throws {TypeError} When the shared policy or its required methods are missing.
 */
function createProjectJournalRepo(db, { policy } = {}) {
  if (typeof policy?.authorize !== 'function' || typeof policy.lockProjectTx !== 'function' ||
      typeof policy.projectMembershipPredicate !== 'function') {
    throw new TypeError('createProjectJournalRepo requires the project authorization policy');
  }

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
    return db.transaction(async (tx) => {
      await policy.lockProjectTx(tx, projectId);
      if (!(await policy.authorize(tx, {
        userId, action: 'project.read', resource: { type: 'project', id: projectId },
      }))) return null;
      const r = await tx.query(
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
    });
  }

  async function listProjectComments(userId) {
    const r = await db.query(
      `SELECT pc.id, pc.project_id, pc.user_id, pc.text, pc.created_at FROM project_comments pc
       WHERE ${policy.projectMembershipPredicate('pc', 'project_id')}
       ORDER BY pc.created_at ASC, pc.id ASC`,
      [userId]
    );
    const editableProjects = new Map();
    for (const projectId of new Set(r.rows.filter((row) => row.user_id === userId).map((row) => row.project_id))) {
      editableProjects.set(projectId, await policy.authorize(db, {
        userId, action: 'project.comment.update', resource: { type: 'project', id: projectId },
      }));
    }
    return r.rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      text: row.text,
      createdAt: row.created_at,
      canEdit: row.user_id === userId && editableProjects.get(row.project_id) === true,
    }));
  }

  async function addProjectComment(userId, projectId, input = {}) {
    const text = String(input.text || '').trim();
    if (!text) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Leerer Kommentar');
    return db.transaction(async (tx) => {
      await policy.lockProjectTx(tx, projectId);
      const allowed = await policy.authorize(tx, {
        userId, action: 'project.comment.create', resource: { type: 'project', id: projectId },
      });
      if (!allowed) return null;
      const id = uid('pc');
      const createdAt = new Date().toISOString();
      await tx.query(
        'INSERT INTO project_comments (id, project_id, user_id, text, created_at) VALUES ($1, $2, $3, $4, $5)',
        [id, projectId, userId, text, createdAt]
      );
      return { id, projectId, text, createdAt };
    });
  }

  async function lockOwnedProjectComment(tx, userId, commentId, action) {
    const candidate = await tx.query(
      'SELECT project_id FROM project_comments WHERE id = $1', [commentId]
    );
    const projectId = candidate.rows[0]?.project_id;
    if (!projectId) return null;
    await policy.lockProjectTx(tx, projectId);
    const current = await tx.query(
      'SELECT project_id, user_id FROM project_comments WHERE id = $1 FOR UPDATE', [commentId]
    );
    if (!current.rows[0] || current.rows[0].project_id !== projectId) return null;
    const readable = await policy.authorize(tx, {
      userId, action: 'project.read', resource: { type: 'project', id: projectId },
    });
    if (!readable) return null;
    if (current.rows[0].user_id !== userId) {
      throw new HttpError(403, ERROR_CODES.FORBIDDEN, 'Kommentar darf nicht bearbeitet werden');
    }
    const allowed = await policy.authorize(tx, {
      userId, action, resource: { type: 'project', id: projectId },
    });
    if (!allowed) throw new HttpError(403, ERROR_CODES.FORBIDDEN, 'Kommentar darf nicht bearbeitet werden');
    return projectId;
  }

  async function updateProjectComment(userId, commentId, input = {}) {
    const text = String(input.text || '').trim();
    if (!text) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Leerer Kommentar');
    return db.transaction(async (tx) => {
      const projectId = await lockOwnedProjectComment(tx, userId, commentId, 'project.comment.update');
      if (!projectId) return null;
      const r = await tx.query(
        `UPDATE project_comments SET text = $1
         WHERE id = $2 AND user_id = $3 AND project_id = $4
         RETURNING id, project_id, text, created_at`,
        [text, commentId, userId, projectId]
      );
      const row = r.rows[0];
      return row ? { id: row.id, projectId: row.project_id, text: row.text, createdAt: row.created_at } : null;
    });
  }

  async function deleteProjectComment(userId, commentId) {
    return db.transaction(async (tx) => {
      const projectId = await lockOwnedProjectComment(tx, userId, commentId, 'project.comment.delete');
      if (!projectId) return false;
      const r = await tx.query(
        'DELETE FROM project_comments WHERE id = $1 AND user_id = $2 AND project_id = $3',
        [commentId, userId, projectId]
      );
      return r.rowCount > 0;
    });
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
