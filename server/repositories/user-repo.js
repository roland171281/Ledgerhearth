'use strict';

const { hashPassword, verifyPassword, hashToken, generateApiToken } = require('../auth');
const { ERROR_CODES, HttpError } = require('../errors');
const {
  uid,
  SUPPORTED_LOCALES,
  SUPPORTED_THEMES,
  HEX_COLOR_RE,
} = require('../domain');

/** Users and API tokens (auth data). */
function createUserRepo(db) {
  async function countUsers() {
    const r = await db.query('SELECT COUNT(*)::int AS cnt FROM users');
    return Number(r.rows[0]?.cnt || 0);
  }

  async function createUser({ username, displayName = '', password, authSource = 'local' }) {
    const uname = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,64}$/.test(uname)) {
      throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid username (2-64 chars: a-z, 0-9, ., _, -)');
    }
    const existing = await getUserByUsername(uname);
    if (existing) throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, `Benutzer "${uname}" existiert bereits`);

    const pwHash = password ? hashPassword(password) : null;
    const id = uid('u');
    const now = new Date().toISOString();
    await db.query(
      `INSERT INTO users (id, username, display_name, password_hash, auth_source, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, TRUE, $6)`,
      [id, uname, String(displayName || uname).trim(), pwHash, authSource, now]
    );
    return getUserById(id);
  }

  async function getUserById(id) {
    const r = await db.query(
      'SELECT id, username, display_name, auth_source, is_active, created_at, locale, theme, accent FROM users WHERE id = $1',
      [id]
    );
    return r.rows[0] || null;
  }

  async function getUserByUsername(username) {
    const r = await db.query(
      'SELECT id, username, display_name, password_hash, auth_source, is_active, created_at, locale, theme, accent FROM users WHERE LOWER(username) = LOWER($1)',
      [String(username || '').trim()]
    );
    return r.rows[0] || null;
  }

  async function verifyUserCredentials(username, password) {
    const user = await getUserByUsername(username);
    if (!user || !user.is_active || !user.password_hash) return null;
    if (!verifyPassword(password, user.password_hash)) return null;
    return {
      id: user.id,
      username: user.username,
      display_name: user.display_name,
      auth_source: user.auth_source,
      is_active: user.is_active,
      created_at: user.created_at,
      locale: user.locale || 'de',
      theme: user.theme || '',
      accent: user.accent || '',
    };
  }

  async function changeUserPassword(userId, oldPassword, newPassword) {
    const r = await db.query('SELECT id, password_hash FROM users WHERE id = $1', [userId]);
    const row = r.rows[0];
    if (!row) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Benutzer nicht gefunden');
    if (row.password_hash && !verifyPassword(oldPassword, row.password_hash)) {
      throw new HttpError(400, ERROR_CODES.INVALID_CREDENTIALS, 'Aktuelles Passwort ist falsch');
    }
    const nextHash = hashPassword(newPassword);
    await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [nextHash, userId]);
    return true;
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
      `SELECT u.id, u.username, u.display_name, u.auth_source, u.is_active, u.created_at,
              u.locale, u.theme, u.accent, t.id AS token_id
       FROM api_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = $1`,
      [tokenHash]
    );
    if (!r.rows[0]) return null;
    const row = r.rows[0];
    // Best-effort last_used_at update (never blocks authentication).
    db.query('UPDATE api_tokens SET last_used_at = $1 WHERE id = $2', [new Date().toISOString(), row.token_id]).catch(() => {});
    return {
      id: row.id,
      username: row.username,
      display_name: row.display_name,
      auth_source: row.auth_source,
      is_active: row.is_active,
      created_at: row.created_at,
      locale: row.locale || 'de',
      theme: row.theme || '',
      accent: row.accent || '',
    };
  }

  /** Updates supported per-user preferences (locale/theme/accent). */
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
    createUser,
    getUserById,
    getUserByUsername,
    verifyUserCredentials,
    changeUserPassword,
    createApiToken,
    listApiTokens,
    deleteApiToken,
    getUserByTokenHash,
    updateUserPreferences,
  };
}

module.exports = { createUserRepo };
