'use strict';

/**
 * Factory module createUserRepo: functions (user-repo-fn-01).
 */

const { lockMembershipUsers } = require('../membership-lock');

function installUserRepoFn01(__ctx) {
    __ctx.assertActiveProjectOwnersRemain = assertActiveProjectOwnersRemain;
    __ctx.lockUserProjects = lockUserProjects;

    __ctx.lockMembershipUsers = lockMembershipUsers;

    async function lockUserProjects(tx, userId) {
      const memberships = await tx.query(
        'SELECT project_id, role FROM project_members WHERE user_id = $1 ORDER BY project_id', [userId]
      );
      const projectIds = memberships.rows.map((row) => row.project_id);
      for (const projectId of projectIds) {
        await tx.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
      }
      return memberships.rows.filter((row) => row.role === 'owner').map((row) => row.project_id);
    }

    async function assertActiveProjectOwnersRemain(tx, userId, projectIds) {
      for (const projectId of projectIds) {
        const owners = await tx.query(
          `SELECT COUNT(*)::int AS count
           FROM project_members pm JOIN users u ON u.id = pm.user_id
           WHERE pm.project_id = $1 AND pm.role = 'owner' AND pm.user_id <> $2
             AND u.is_active = TRUE AND u.deleted_at IS NULL`,
          [projectId, userId]
        );
        if (Number(owners.rows[0]?.count || 0) === 0) {
          throw new __ctx.HttpError(409, __ctx.ERROR_CODES.PROJECT_LAST_OWNER,
            'Vor dem Deaktivieren oder Löschen muss ein weiterer aktiver Projekt-Owner zugewiesen werden');
        }
      }
    }
  
    async function countUsers() {
      const r = await __ctx.db.query('SELECT COUNT(*)::int AS cnt FROM users');
      return Number(r.rows[0]?.cnt || 0);
    }
  
  
  
    async function countActiveAdmins() {
      const r = await __ctx.db.query(
        "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND is_active = TRUE AND deleted_at IS NULL"
      );
      return Number(r.rows[0]?.cnt || 0);
    }
  
  
  
    async function lockActiveAdmins(tx) {
      const r = await tx.query(
        "SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE AND deleted_at IS NULL ORDER BY id FOR UPDATE"
      );
      return r.rows.map((x) => x.id);
    }
  
  
  
    async function insertUserTx(tx, { username, displayName = '', password, authSource = 'local', role = 'member', mustChangePassword = false }) {
      const uname = __ctx.normalizeUsername(username);
      __ctx.validateUsername(uname);
      const userRole = __ctx.validateRole(role);
      const existing = await tx.query('SELECT id FROM users WHERE LOWER(username) = LOWER($1)', [uname]);
      if (existing.rows[0]) throw new __ctx.HttpError(400, __ctx.ERROR_CODES.USER_EXISTS, `Benutzer "${uname}" existiert bereits`);
  
      const pwHash = password ? __ctx.hashPassword(password) : null;
      const id = __ctx.uid('u');
      const now = new Date().toISOString();
      await tx.query(
        `INSERT INTO users (id, username, display_name, password_hash, auth_source, role, is_active,
                            must_change_password, created_at, session_version)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8, 0)`,
        [id, uname, String(displayName || uname).trim(), pwHash, String(authSource || 'local'), userRole, !!mustChangePassword, now]
      );
      return id;
    }

    async function lockInitialSetupTx(tx) {
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['auth-initial-setup']);
    }

    async function createUser(options) {
      const id = await __ctx.db.transaction(async (tx) => {
        await lockInitialSetupTx(tx);
        return insertUserTx(tx, options);
      });
      return __ctx.getUserById(id);
    }

    async function createInitialAdmin({ username, displayName = '', password }) {
      const id = await __ctx.db.transaction(async (tx) => {
        await lockInitialSetupTx(tx);
        const users = await tx.query('SELECT COUNT(*)::int AS cnt FROM users');
        if (Number(users.rows[0]?.cnt || 0) > 0) return null;
        return insertUserTx(tx, { username, displayName, password, authSource: 'local', role: 'admin' });
      });
      return id ? __ctx.getUserById(id) : null;
    }

    async function createUserWithFirstAdminRole({ username, displayName = '', password }) {
      const id = await __ctx.db.transaction(async (tx) => {
        await lockInitialSetupTx(tx);
        const users = await tx.query('SELECT COUNT(*)::int AS cnt FROM users');
        const role = Number(users.rows[0]?.cnt || 0) === 0 ? 'admin' : 'member';
        return insertUserTx(tx, { username, displayName, password, role });
      });
      return __ctx.getUserById(id);
    }
  
  
  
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
  
  
  
    async function listUsers({ includeDeleted = false } = {}) {
      const where = includeDeleted ? '' : 'WHERE deleted_at IS NULL';
      const r = await __ctx.db.query(
        `SELECT ${__ctx.USER_COLUMNS} FROM users ${where}
         ORDER BY (role = 'admin') DESC, is_active DESC, LOWER(username) ASC`
      );
      return r.rows.map((row) => __ctx.mapUser(row));
    }
  
  
  
    async function setUserRole(userId, role) {
      const nextRole = __ctx.validateRole(role);
      return __ctx.db.transaction(async (tx) => {
        const r = await tx.query('SELECT id, role, is_active, deleted_at FROM users WHERE id = $1', [userId]);
        const user = r.rows[0];
        if (!user || user.deleted_at) throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
        await __ctx.lockActiveAdmins(tx);
        if (user.role === 'admin' && nextRole !== 'admin') {
          const cnt = await tx.query(
            "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND is_active = TRUE AND deleted_at IS NULL AND id <> $1",
            [userId]
          );
          if (Number(cnt.rows[0]?.cnt || 0) === 0) {
            throw new __ctx.HttpError(400, __ctx.ERROR_CODES.LAST_ADMIN, 'Der letzte aktive Admin kann nicht degradiert werden');
          }
        }
        await tx.query('UPDATE users SET role = $1 WHERE id = $2', [nextRole, userId]);
        return true;
      }).then(() => __ctx.getUserById(userId));
    }
  
  
  
    async function setUserActive(userId, active) {
      const nextActive = !!active;
      return __ctx.db.transaction(async (tx) => {
        await __ctx.lockMembershipUsers(tx, [userId]);
        const initial = await tx.query('SELECT id, is_active, deleted_at FROM users WHERE id = $1', [userId]);
        if (!initial.rows[0] || initial.rows[0].deleted_at) {
          throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
        }
        const projectIds = !nextActive && initial.rows[0].is_active
          ? await __ctx.lockUserProjects(tx, userId) : [];
        await __ctx.lockActiveAdmins(tx);
        const r = await tx.query('SELECT id, role, is_active, deleted_at FROM users WHERE id = $1 FOR UPDATE', [userId]);
        const user = r.rows[0];
        if (!user || user.deleted_at) throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
        if (!nextActive && user.is_active && user.role === 'admin') {
          const cnt = await tx.query(
            "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND is_active = TRUE AND deleted_at IS NULL AND id <> $1",
            [userId]
          );
          if (Number(cnt.rows[0]?.cnt || 0) === 0) {
            throw new __ctx.HttpError(400, __ctx.ERROR_CODES.LAST_ADMIN, 'Der letzte aktive Admin kann nicht deaktiviert werden');
          }
        }
        if (!nextActive && user.is_active) await __ctx.assertActiveProjectOwnersRemain(tx, userId, projectIds);
        await tx.query(
          `UPDATE users
           SET is_active = $1,
               session_version = CASE WHEN $1 = FALSE THEN session_version + 1 ELSE session_version END
           WHERE id = $2`,
          [nextActive, userId]
        );
        if (!nextActive && user.is_active) {
          await tx.query('DELETE FROM api_tokens WHERE user_id = $1', [userId]);
        }
        return true;
      }).then(() => __ctx.getUserById(userId));
    }
  
  
  
    async function resetUserPassword(userId, newPassword) {
      const nextHash = __ctx.hashPassword(newPassword);
      return __ctx.db.transaction(async (tx) => {
        await __ctx.lockMembershipUsers(tx, [userId]);
        const r = await tx.query('SELECT id, deleted_at FROM users WHERE id = $1 FOR UPDATE', [userId]);
        if (!r.rows[0] || r.rows[0].deleted_at) {
          throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
        }
        await tx.query(
          `UPDATE users
           SET password_hash = $1, must_change_password = TRUE, session_version = session_version + 1
           WHERE id = $2`,
          [nextHash, userId]
        );
        await tx.query('DELETE FROM api_tokens WHERE user_id = $1', [userId]);
        return true;
      }).then(() => __ctx.getUserById(userId));
    }
  
  
  
    async function revokeUserSessions(userId) {
      const r = await __ctx.db.query(
        'UPDATE users SET session_version = session_version + 1 WHERE id = $1 AND deleted_at IS NULL',
        [userId]
      );
      if (!r.rowCount) throw new __ctx.HttpError(404, __ctx.ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
      return true;
    }
  
  
  
    async function revokeUserTokens(userId) {
      return __ctx.db.transaction(async (tx) => {
        await __ctx.lockMembershipUsers(tx, [userId]);
        const r = await tx.query('DELETE FROM api_tokens WHERE user_id = $1', [userId]);
        return r.rowCount || 0;
      });
    }

  return { countUsers, countActiveAdmins, lockActiveAdmins, createUser, createInitialAdmin, createUserWithFirstAdminRole, getUserById, getUserByUsername, verifyUserCredentials, verifyUserPassword, changeUserPassword, listUsers, setUserRole, setUserActive, resetUserPassword, revokeUserSessions, revokeUserTokens };
}

module.exports = { installUserRepoFn01 };
