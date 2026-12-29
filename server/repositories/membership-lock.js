'use strict';

/** Shared advisory locking and active-actor checks for project membership operations. */

const { ERROR_CODES, HttpError } = require('../errors');

/**
 * Serialize membership and account changes for the same users.
 * @param {object} tx Transaction query interface.
 * @param {string[]} userIds User IDs whose membership state is changing.
 * @returns {Promise<void>} Resolves after all advisory locks are acquired.
 */
async function lockMembershipUsers(tx, userIds) {
  for (const id of [...new Set(userIds.map(String))].sort()) {
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`project-membership:${id}`]);
  }
}

/**
 * Reject a stale request from an account disabled while it waited for the lock.
 * @param {object} tx Transaction query interface.
 * @param {string} userId Authenticated actor ID.
 * @returns {Promise<void>} Resolves for an active account.
 * @throws {HttpError} When the actor is missing, inactive, or soft-deleted.
 */
async function requireActiveActor(tx, userId) {
  const result = await tx.query('SELECT is_active, deleted_at FROM users WHERE id = $1', [userId]);
  if (!result.rows[0] || !result.rows[0].is_active || result.rows[0].deleted_at) {
    throw new HttpError(401, ERROR_CODES.USER_INACTIVE, 'Benutzerkonto ist deaktiviert');
  }
}

module.exports = { lockMembershipUsers, requireActiveActor };
