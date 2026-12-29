'use strict';

/**
 * API token creation, authentication, and revocation operations.
 */

function installUserApiTokens(__ctx) {
    async function createApiToken(userId, label = 'MCP', expectedSessionVersion = null, authenticatedTokenId = null) {
      const id = __ctx.uid('tok');
      const raw = __ctx.generateApiToken();
      const tokenHash = __ctx.hashToken(raw);
      const now = new Date().toISOString();
      await __ctx.db.transaction(async (tx) => {
        await __ctx.lockMembershipUsers(tx, [userId]);
        const account = await tx.query('SELECT is_active, deleted_at, session_version FROM users WHERE id = $1 FOR UPDATE', [userId]);
        if (!account.rows[0] || !account.rows[0].is_active || account.rows[0].deleted_at) {
          throw new __ctx.HttpError(401, __ctx.ERROR_CODES.USER_INACTIVE, 'Benutzerkonto ist deaktiviert');
        }
        if (expectedSessionVersion !== null && Number(account.rows[0].session_version) !== Number(expectedSessionVersion)) {
          throw new __ctx.HttpError(401, __ctx.ERROR_CODES.AUTH_REQUIRED, 'Sitzung ist nicht mehr gültig');
        }
        if (authenticatedTokenId) {
          const token = await tx.query('SELECT id FROM api_tokens WHERE id = $1 AND user_id = $2', [authenticatedTokenId, userId]);
          if (!token.rows[0]) throw new __ctx.HttpError(401, __ctx.ERROR_CODES.AUTH_REQUIRED, 'Token ist nicht mehr gültig');
        }
        await tx.query(
          'INSERT INTO api_tokens (id, user_id, token_hash, label, created_at) VALUES ($1, $2, $3, $4, $5)',
          [id, userId, tokenHash, String(label || 'MCP').trim().slice(0, 80), now]
        );
      });
      return { id, label: String(label || 'MCP').trim().slice(0, 80), token: raw, createdAt: now };
    }
  
  
  
    async function listApiTokens(userId) {
      const r = await __ctx.db.query(
        'SELECT id, label, created_at, last_used_at FROM api_tokens WHERE user_id = $1 ORDER BY created_at DESC',
        [userId]
      );
      return r.rows.map((x) => ({
        id: x.id,
        label: x.label,
        createdAt: x.created_at,
        lastUsedAt: x.last_used_at,
      }));
    }
  
  
  
    async function deleteApiToken(userId, tokenId) {
      return __ctx.db.transaction(async (tx) => {
        await __ctx.lockMembershipUsers(tx, [userId]);
        const r = await tx.query('DELETE FROM api_tokens WHERE id = $1 AND user_id = $2', [tokenId, userId]);
        return r.rowCount > 0;
      });
    }
  
  
  
    async function getUserByTokenHash(tokenHash) {
      const r = await __ctx.db.query(
        `SELECT ${__ctx.USER_COLUMNS_U}, t.id AS token_id
         FROM api_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = $1`,
        [tokenHash]
      );
      if (!r.rows[0]) return null;
      const row = r.rows[0];
      if (row.deleted_at) return null;
      // Best-effort last_used_at update (never blocks authentication).
      __ctx.db.query('UPDATE api_tokens SET last_used_at = $1 WHERE id = $2', [new Date().toISOString(), row.token_id]).catch(() => {});
      return { ...__ctx.mapUser(row), apiTokenId: row.token_id };
    }
  
  
  
  return { createApiToken, listApiTokens, deleteApiToken, getUserByTokenHash };
}

module.exports = { installUserApiTokens };
