'use strict';

const { hashPassword, verifyPassword, hashToken, generateApiToken } = require('../auth');
const { ERROR_CODES, HttpError } = require('../errors');
const {
  uid,
  USER_ROLES,
  SUPPORTED_LOCALES,
  SUPPORTED_THEMES,
  SUPPORTED_FONT_SIZES,
  HEX_COLOR_RE,
} = require('../domain');

const USER_COLUMNS = `id, username, display_name, role, auth_source, is_active, created_at,
  last_login_at, session_version, must_change_password, deleted_at, locale, theme, accent, font_size`;
const USER_COLUMNS_U = `u.id, u.username, u.display_name, u.role, u.auth_source, u.is_active, u.created_at,
  u.last_login_at, u.session_version, u.must_change_password, u.deleted_at, u.locale, u.theme, u.accent, u.font_size`;

function normalizeUsername(value) {
  return String(value || '').trim().toLowerCase();
}

function validateUsername(username) {
  if (!/^[a-z0-9._-]{2,64}$/.test(username)) {
    throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid username (2-64 chars: a-z, 0-9, ., _, -)');
  }
}

function validateRole(role) {
  const value = String(role || 'member').trim().toLowerCase();
  if (!USER_ROLES.has(value)) {
    throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Unsupported role: ' + role);
  }
  return value;
}

function mapUser(row, { includePassword = false } = {}) {
  if (!row) return null;
  const user = {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    role: row.role || 'member',
    auth_source: row.auth_source || 'local',
    is_active: !!row.is_active,
    created_at: row.created_at,
    last_login_at: row.last_login_at || null,
    session_version: Number(row.session_version || 0),
    must_change_password: !!row.must_change_password,
    deleted_at: row.deleted_at || null,
    locale: row.locale || 'de',
    theme: row.theme || '',
    accent: row.accent || '',
    font_size: row.font_size || 'normal',
  };
  if (includePassword) user.password_hash = row.password_hash || null;
  return user;
}

/** Users, local administration and API tokens (auth data). */
function createUserRepo(db) {
  async function countUsers() {
    const r = await db.query('SELECT COUNT(*)::int AS cnt FROM users');
    return Number(r.rows[0]?.cnt || 0);
  }

  async function countActiveAdmins() {
    const r = await db.query(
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

  async function createUser({ username, displayName = '', password, authSource = 'local', role = 'member', mustChangePassword = false }) {
    const uname = normalizeUsername(username);
    validateUsername(uname);
    const userRole = validateRole(role);
    const existing = await getUserByUsername(uname);
    if (existing) throw new HttpError(400, ERROR_CODES.USER_EXISTS, `Benutzer "${uname}" existiert bereits`);

    const pwHash = password ? hashPassword(password) : null;
    const id = uid('u');
    const now = new Date().toISOString();
    await db.query(
      `INSERT INTO users (id, username, display_name, password_hash, auth_source, role, is_active,
                          must_change_password, created_at, session_version)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8, 0)`,
      [id, uname, String(displayName || uname).trim(), pwHash, String(authSource || 'local'), userRole, !!mustChangePassword, now]
    );
    return getUserById(id);
  }

  async function getUserById(id) {
    const r = await db.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
    return mapUser(r.rows[0]);
  }

  async function getUserByUsername(username) {
    const r = await db.query(
      `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE LOWER(username) = LOWER($1)`,
      [String(username || '').trim()]
    );
    return mapUser(r.rows[0], { includePassword: true });
  }

  async function verifyUserCredentials(username, password) {
    const user = await getUserByUsername(username);
    if (!user || !user.is_active || user.deleted_at || !user.password_hash) return null;
    if (!verifyPassword(password, user.password_hash)) return null;
    const now = new Date().toISOString();
    await db.query('UPDATE users SET last_login_at = $1 WHERE id = $2', [now, user.id]);
    user.last_login_at = now;
    delete user.password_hash;
    return user;
  }

  async function verifyUserPassword(userId, password) {
    const r = await db.query('SELECT password_hash, is_active, deleted_at FROM users WHERE id = $1', [userId]);
    const row = r.rows[0];
    if (!row || !row.is_active || row.deleted_at || !row.password_hash) return false;
    return verifyPassword(password, row.password_hash);
  }

  async function changeUserPassword(userId, oldPassword, newPassword) {
    const r = await db.query('SELECT id, password_hash, deleted_at FROM users WHERE id = $1', [userId]);
    const row = r.rows[0];
    if (!row || row.deleted_at) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
    if (row.password_hash && !verifyPassword(oldPassword, row.password_hash)) {
      throw new HttpError(400, ERROR_CODES.INVALID_CREDENTIALS, 'Aktuelles Passwort ist falsch');
    }
    const nextHash = hashPassword(newPassword);
    await db.query(
      `UPDATE users
       SET password_hash = $1, must_change_password = FALSE, session_version = session_version + 1
       WHERE id = $2`,
      [nextHash, userId]
    );
    return getUserById(userId);
  }

  async function listUsers({ includeDeleted = false } = {}) {
    const where = includeDeleted ? '' : 'WHERE deleted_at IS NULL';
    const r = await db.query(
      `SELECT ${USER_COLUMNS} FROM users ${where}
       ORDER BY (role = 'admin') DESC, is_active DESC, LOWER(username) ASC`
    );
    return r.rows.map((row) => mapUser(row));
  }

  async function setUserRole(userId, role) {
    const nextRole = validateRole(role);
    return db.transaction(async (tx) => {
      const r = await tx.query('SELECT id, role, is_active, deleted_at FROM users WHERE id = $1', [userId]);
      const user = r.rows[0];
      if (!user || user.deleted_at) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
      await lockActiveAdmins(tx);
      if (user.role === 'admin' && nextRole !== 'admin') {
        const cnt = await tx.query(
          "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND is_active = TRUE AND deleted_at IS NULL AND id <> $1",
          [userId]
        );
        if (Number(cnt.rows[0]?.cnt || 0) === 0) {
          throw new HttpError(400, ERROR_CODES.LAST_ADMIN, 'Der letzte aktive Admin kann nicht degradiert werden');
        }
      }
      await tx.query('UPDATE users SET role = $1 WHERE id = $2', [nextRole, userId]);
      return true;
    }).then(() => getUserById(userId));
  }

  async function setUserActive(userId, active) {
    const nextActive = !!active;
    return db.transaction(async (tx) => {
      const r = await tx.query('SELECT id, role, is_active, deleted_at FROM users WHERE id = $1', [userId]);
      const user = r.rows[0];
      if (!user || user.deleted_at) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
      await lockActiveAdmins(tx);
      if (!nextActive && user.is_active && user.role === 'admin') {
        const cnt = await tx.query(
          "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND is_active = TRUE AND deleted_at IS NULL AND id <> $1",
          [userId]
        );
        if (Number(cnt.rows[0]?.cnt || 0) === 0) {
          throw new HttpError(400, ERROR_CODES.LAST_ADMIN, 'Der letzte aktive Admin kann nicht deaktiviert werden');
        }
      }
      await tx.query(
        `UPDATE users
         SET is_active = $1,
             session_version = CASE WHEN $1 = FALSE THEN session_version + 1 ELSE session_version END
         WHERE id = $2`,
        [nextActive, userId]
      );
      return true;
    }).then(() => getUserById(userId));
  }

  async function resetUserPassword(userId, newPassword) {
    const nextHash = hashPassword(newPassword);
    return db.transaction(async (tx) => {
      const r = await tx.query('SELECT id, deleted_at FROM users WHERE id = $1', [userId]);
      if (!r.rows[0] || r.rows[0].deleted_at) {
        throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
      }
      await tx.query(
        `UPDATE users
         SET password_hash = $1, must_change_password = TRUE, session_version = session_version + 1
         WHERE id = $2`,
        [nextHash, userId]
      );
      await tx.query('DELETE FROM api_tokens WHERE user_id = $1', [userId]);
      return true;
    }).then(() => getUserById(userId));
  }

  async function revokeUserSessions(userId) {
    const r = await db.query(
      'UPDATE users SET session_version = session_version + 1 WHERE id = $1 AND deleted_at IS NULL',
      [userId]
    );
    if (!r.rowCount) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
    return true;
  }

  async function revokeUserTokens(userId) {
    const r = await db.query('DELETE FROM api_tokens WHERE user_id = $1', [userId]);
    return r.rowCount || 0;
  }

  async function softDeleteUser(userId) {
    return db.transaction(async (tx) => {
      const r = await tx.query('SELECT id, role, is_active, deleted_at FROM users WHERE id = $1', [userId]);
      const user = r.rows[0];
      if (!user || user.deleted_at) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
      await lockActiveAdmins(tx);
      if (user.is_active && user.role === 'admin') {
        const cnt = await tx.query(
          "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND is_active = TRUE AND deleted_at IS NULL AND id <> $1",
          [userId]
        );
        if (Number(cnt.rows[0]?.cnt || 0) === 0) {
          throw new HttpError(400, ERROR_CODES.LAST_ADMIN, 'Der letzte aktive Admin kann nicht gelöscht werden');
        }
      }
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

  async function createApiToken(userId, label = 'MCP') {
    const id = uid('tok');
    const raw = generateApiToken();
    const tokenHash = hashToken(raw);
    const now = new Date().toISOString();
    await db.query(
      'INSERT INTO api_tokens (id, user_id, token_hash, label, created_at) VALUES ($1, $2, $3, $4, $5)',
      [id, userId, tokenHash, String(label || 'MCP').trim().slice(0, 80), now]
    );
    return { id, label: String(label || 'MCP').trim().slice(0, 80), token: raw, createdAt: now };
  }

  async function listApiTokens(userId) {
    const r = await db.query(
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
    const r = await db.query('DELETE FROM api_tokens WHERE id = $1 AND user_id = $2', [tokenId, userId]);
    return r.rowCount > 0;
  }

  async function getUserByTokenHash(tokenHash) {
    const r = await db.query(
      `SELECT ${USER_COLUMNS_U}, t.id AS token_id
       FROM api_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = $1`,
      [tokenHash]
    );
    if (!r.rows[0]) return null;
    const row = r.rows[0];
    if (row.deleted_at) return null;
    // Best-effort last_used_at update (never blocks authentication).
    db.query('UPDATE api_tokens SET last_used_at = $1 WHERE id = $2', [new Date().toISOString(), row.token_id]).catch(() => {});
    return mapUser(row);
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
      if (!SUPPORTED_LOCALES.has(locale)) {
        throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Unsupported locale: ' + patch.locale);
      }
      addSet('locale', locale);
    }

    if (patch.theme !== undefined) {
      const theme = String(patch.theme || '').trim().toLowerCase();
      if (!SUPPORTED_THEMES.has(theme)) {
        throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Unsupported theme: ' + patch.theme);
      }
      addSet('theme', theme);
    }

    if (patch.accent !== undefined) {
      const accent = String(patch.accent || '').trim();
      if (accent && !HEX_COLOR_RE.test(accent)) {
        throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid accent color: ' + patch.accent);
      }
      addSet('accent', accent.toLowerCase());
    }

    if (patch.font_size !== undefined) {
      const fontSize = String(patch.font_size || '').trim().toLowerCase();
      if (!SUPPORTED_FONT_SIZES.has(fontSize)) {
        throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Unsupported font size: ' + patch.font_size);
      }
      addSet('font_size', fontSize);
    }

    if (sets.length) {
      vals.push(userId);
      const r = await db.query(
        `UPDATE users SET ${sets.join(', ')} WHERE id = $${vals.length}`,
        vals
      );
      if (!r.rowCount) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
    }

    return getUserById(userId);
  }

  return {
    countUsers,
    countActiveAdmins,
    createUser,
    getUserById,
    getUserByUsername,
    verifyUserCredentials,
    verifyUserPassword,
    changeUserPassword,
    listUsers,
    setUserRole,
    setUserActive,
    resetUserPassword,
    revokeUserSessions,
    revokeUserTokens,
    softDeleteUser,
    createApiToken,
    listApiTokens,
    deleteApiToken,
    getUserByTokenHash,
    updateUserPreferences,
  };
}

module.exports = { createUserRepo };
