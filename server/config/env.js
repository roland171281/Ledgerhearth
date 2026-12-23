'use strict';

/**
 * Reads a renamed Ledgerhearth environment variable with a legacy fallback.
 * An explicitly set empty primary value takes precedence over the legacy one.
 *
 * @param {string} legacyName Existing MYTODOS_* setting name.
 * @param {string} [fallback] Value returned only when neither name is set.
 * @param {NodeJS.ProcessEnv} [env] Environment map, injectable for tests.
 * @returns {string|undefined} Configured value or fallback.
 */
function getEnv(legacyName, fallback, env = process.env) {
  const primaryName = legacyName.startsWith('MYTODOS_')
    ? `LEDGERHEARTH_${legacyName.slice('MYTODOS_'.length)}`
    : legacyName;
  if (Object.hasOwn(env, primaryName)) return env[primaryName];
  if (Object.hasOwn(env, legacyName)) return env[legacyName];
  return fallback;
}

module.exports = { getEnv };
