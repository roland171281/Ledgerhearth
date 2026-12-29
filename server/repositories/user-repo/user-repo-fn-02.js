'use strict';

/**
 * Factory module createUserRepo: functions (user-repo-fn-02).
 */

function installUserRepoFn02(__ctx) {
  
  
    async function softDeleteUser(userId) {
      return __ctx.db.transaction(async (tx) => {
        await __ctx.lockMembershipUsers(tx, [userId]);
        const initial = await tx.query('SELECT id, deleted_at FROM users WHERE id = $1', [userId]);
        if (!initial.rows[0] || initial.rows[0].deleted_at) {
          throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
        }
        const projectIds = await __ctx.lockUserProjects(tx, userId);
        await __ctx.lockActiveAdmins(tx);
        const r = await tx.query('SELECT id, role, is_active, deleted_at FROM users WHERE id = $1 FOR UPDATE', [userId]);
        const user = r.rows[0];
        if (!user || user.deleted_at) throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
        if (user.is_active && user.role === 'admin') {
          const cnt = await tx.query(
            "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND is_active = TRUE AND deleted_at IS NULL AND id <> $1",
            [userId]
          );
          if (Number(cnt.rows[0]?.cnt || 0) === 0) {
            throw new __ctx.HttpError(400, __ctx.ERROR_CODES.LAST_ADMIN, 'Der letzte aktive Admin kann nicht gelöscht werden');
          }
        }
        await __ctx.assertActiveProjectOwnersRemain(tx, userId, projectIds);
        const now = new Date().toISOString();
        await tx.query(
          `UPDATE users
           SET is_active = FALSE,
               deleted_at = $1,
               username = $2,
               display_name = 'Gelöschter Benutzer',
               password_hash = NULL,
               session_version = session_version + 1
           WHERE id = $3`,
          [now, `deleted_${userId}`, userId]
        );
        await tx.query('DELETE FROM api_tokens WHERE user_id = $1', [userId]);
        return true;
      });
    }
  
  
  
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
  
  
  
    /** Updates supported per-user preferences (locale/theme/accent/font size). */
    async function updateUserPreferences(userId, patch = {}) {
      const sets = [];
      const vals = [];
      const addSet = (col, value) => {
        vals.push(value);
        sets.push(`${col} = $${vals.length}`);
      };
  
      if (patch.locale !== undefined) {
        const locale = String(patch.locale || '').trim().toLowerCase();
        if (!__ctx.SUPPORTED_LOCALES.has(locale)) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Unsupported locale: ' + patch.locale);
        }
        addSet('locale', locale);
      }
  
      if (patch.theme !== undefined) {
        const theme = String(patch.theme || '').trim().toLowerCase();
        if (!__ctx.SUPPORTED_THEMES.has(theme)) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Unsupported theme: ' + patch.theme);
        }
        addSet('theme', theme);
      }
  
      if (patch.accent !== undefined) {
        const accent = String(patch.accent || '').trim();
        if (accent && !__ctx.HEX_COLOR_RE.test(accent)) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Invalid accent color: ' + patch.accent);
        }
        addSet('accent', accent.toLowerCase());
      }
  
      if (patch.font_size !== undefined) {
        const fontSize = String(patch.font_size || '').trim().toLowerCase();
        if (!__ctx.SUPPORTED_FONT_SIZES.has(fontSize)) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.VALIDATION_ERROR, 'Unsupported font size: ' + patch.font_size);
        }
        addSet('font_size', fontSize);
      }
  
      if (sets.length) {
        vals.push(userId);
        const r = await __ctx.db.query(
          `UPDATE users SET ${sets.join(', ')} WHERE id = $${vals.length}`,
          vals
        );
        if (!r.rowCount) throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
      }
  
      return __ctx.getUserById(userId);
    }

  return { softDeleteUser, createApiToken, listApiTokens, deleteApiToken, getUserByTokenHash, updateUserPreferences };
}

module.exports = { installUserRepoFn02 };
