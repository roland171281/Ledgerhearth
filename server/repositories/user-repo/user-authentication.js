'use strict';

/**
 * User lookup and credential verification operations.
 */

function installUserAuthentication(__ctx) {
    async function getUserById(id) {
      const r = await __ctx.db.query(`SELECT ${__ctx.USER_COLUMNS} FROM users WHERE id = $1`, [id]);
      return __ctx.mapUser(r.rows[0]);
    }
  
  
  
    async function getUserByUsername(username) {
      const r = await __ctx.db.query(
        `SELECT ${__ctx.USER_COLUMNS}, password_hash FROM users WHERE LOWER(username) = LOWER($1)`,
        [String(username || '').trim()]
      );
      return __ctx.mapUser(r.rows[0], { includePassword: true });
    }
  
  
  
    async function verifyUserCredentials(username, password) {
      const user = await __ctx.getUserByUsername(username);
      if (!user || !user.is_active || user.deleted_at || !user.password_hash) return null;
      if (!__ctx.verifyPassword(password, user.password_hash)) return null;
      const now = new Date().toISOString();
      await __ctx.db.query('UPDATE users SET last_login_at = $1 WHERE id = $2', [now, user.id]);
      user.last_login_at = now;
      delete user.password_hash;
      return user;
    }
  
  
  
    async function verifyUserPassword(userId, password) {
      const r = await __ctx.db.query('SELECT password_hash, is_active, deleted_at FROM users WHERE id = $1', [userId]);
      const row = r.rows[0];
      if (!row || !row.is_active || row.deleted_at || !row.password_hash) return false;
      return __ctx.verifyPassword(password, row.password_hash);
    }
  
  
  
    async function changeUserPassword(userId, oldPassword, newPassword) {
      const nextHash = __ctx.hashPassword(newPassword);
      await __ctx.db.transaction(async (tx) => {
        await __ctx.lockMembershipUsers(tx, [userId]);
        const r = await tx.query('SELECT password_hash, is_active, deleted_at FROM users WHERE id = $1 FOR UPDATE', [userId]);
        const row = r.rows[0];
        if (!row || row.deleted_at) throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
        if (!row.is_active) throw new __ctx.HttpError(401, __ctx.ERROR_CODES.USER_INACTIVE, 'Benutzerkonto ist deaktiviert');
        if (row.password_hash && !__ctx.verifyPassword(oldPassword, row.password_hash)) {
          throw new __ctx.HttpError(400, __ctx.ERROR_CODES.INVALID_CREDENTIALS, 'Aktuelles Passwort ist falsch');
        }
        await tx.query(
          `UPDATE users
           SET password_hash = $1, must_change_password = FALSE, session_version = session_version + 1
           WHERE id = $2`,
          [nextHash, userId]
        );
      });
      return __ctx.getUserById(userId);
    }
  
  
  
  return { getUserById, getUserByUsername, verifyUserCredentials, verifyUserPassword, changeUserPassword };
}

module.exports = { installUserAuthentication };
