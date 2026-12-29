'use strict';

/**
 * Initial user creation and administrator setup operations.
 */

function installUserInitialSetup(__ctx) {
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
  
  
  
  return { countUsers, countActiveAdmins, lockActiveAdmins, createUser, createInitialAdmin, createUserWithFirstAdminRole };
}

module.exports = { installUserInitialSetup };
