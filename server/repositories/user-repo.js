'use strict';

const { installUserInitialSetup } = require('./user-repo/user-initial-setup.js');
const { installUserAccountAdministration } = require('./user-repo/user-account-administration.js');
const { installUserAuthentication } = require('./user-repo/user-authentication.js');
const { installUserAccountRemoval } = require('./user-repo/user-account-removal.js');
const { installUserApiTokens } = require('./user-repo/user-api-tokens.js');
const { installUserPreferences } = require('./user-repo/user-preferences.js');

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
  const __ctx = {
    db,
    normalizeUsername,
    validateUsername,
    validateRole,
    HttpError,
    ERROR_CODES,
    hashPassword,
    uid,
    USER_COLUMNS,
    mapUser,
    verifyPassword,
    generateApiToken,
    hashToken,
    USER_COLUMNS_U,
    SUPPORTED_LOCALES,
    SUPPORTED_THEMES,
    HEX_COLOR_RE,
    SUPPORTED_FONT_SIZES,
  };
  for (const install of [installUserInitialSetup, installUserAccountAdministration, installUserAuthentication, installUserAccountRemoval, installUserApiTokens, installUserPreferences]) {
    Object.assign(__ctx, install(__ctx));
  }



  return {
    countUsers: __ctx.countUsers,
    countActiveAdmins: __ctx.countActiveAdmins,
    createUser: __ctx.createUser,
    createInitialAdmin: __ctx.createInitialAdmin,
    createUserWithFirstAdminRole: __ctx.createUserWithFirstAdminRole,
    getUserById: __ctx.getUserById,
    getUserByUsername: __ctx.getUserByUsername,
    verifyUserCredentials: __ctx.verifyUserCredentials,
    verifyUserPassword: __ctx.verifyUserPassword,
    changeUserPassword: __ctx.changeUserPassword,
    listUsers: __ctx.listUsers,
    setUserRole: __ctx.setUserRole,
    setUserActive: __ctx.setUserActive,
    resetUserPassword: __ctx.resetUserPassword,
    revokeUserSessions: __ctx.revokeUserSessions,
    revokeUserTokens: __ctx.revokeUserTokens,
    softDeleteUser: __ctx.softDeleteUser,
    createApiToken: __ctx.createApiToken,
    listApiTokens: __ctx.listApiTokens,
    deleteApiToken: __ctx.deleteApiToken,
    getUserByTokenHash: __ctx.getUserByTokenHash,
    updateUserPreferences: __ctx.updateUserPreferences,
  };
}

module.exports = { createUserRepo };
