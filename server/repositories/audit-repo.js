'use strict';

const { uid } = require('../domain');

/** Append-only audit trail for administrative actions. */
function createAuditRepo(db) {
  async function recordAudit({ actorUserId = null, targetUserId = null, action, details = '' } = {}) {
    const id = uid('a');
    const payload = typeof details === 'string' ? details : JSON.stringify(details || {});
    await db.query(
      `INSERT INTO audit_log (id, actor_user_id, target_user_id, action, details, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [id, actorUserId, targetUserId, String(action || ''), String(payload || '')]
    );
    return id;
  }

  async function listAudit(limit = 100) {
    const n = Math.max(1, Math.min(500, Number(limit) || 100));
    const r = await db.query(
      `SELECT a.id, a.actor_user_id, a.target_user_id, a.action, a.details, a.created_at,
              actor.username AS actor_username, target.username AS target_username
       FROM audit_log a
       LEFT JOIN users actor ON actor.id = a.actor_user_id
       LEFT JOIN users target ON target.id = a.target_user_id
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT $1`,
      [n]
    );
    return r.rows.map((row) => ({
      id: row.id,
      actorUserId: row.actor_user_id,
      actorUsername: row.actor_username || null,
      targetUserId: row.target_user_id,
      targetUsername: row.target_username || null,
      action: row.action,
      details: row.details || '',
      createdAt: row.created_at,
    }));
  }

  return { recordAudit, listAudit };
}

module.exports = { createAuditRepo };
