'use strict';

/**
 * User account removal operations.
 */

function installUserAccountRemoval(__ctx) {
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
  
  
  
  return { softDeleteUser };
}

module.exports = { installUserAccountRemoval };
