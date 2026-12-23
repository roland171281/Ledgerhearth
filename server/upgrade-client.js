'use strict';

const { ERROR_CODES, HttpError } = require('./errors');
const { getEnv } = require('./config/env');

/**
 * Narrow client for the host-side upgrade helper.
 *
 * The web process never runs upgrade commands itself. It only talks to this
 * loopback helper with a fixed request shape; the helper owns the actual
 * spawn/stop/backup/rollback logic.
 */
function createUpgradeClient(options = {}) {
  const baseUrl = options.baseUrl || getEnv('MYTODOS_UPGRADE_HELPER_URL') || '';
  const token = options.token || getEnv('MYTODOS_UPGRADE_HELPER_TOKEN') || '';
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const enabled = Boolean(baseUrl && token && typeof fetchImpl === 'function');

  async function request(method, pathname, body) {
    if (!enabled) {
      throw new HttpError(
        503,
        ERROR_CODES.UPGRADE_HELPER_DISABLED,
        'Host-Upgrade-Helper ist nicht konfiguriert'
      );
    }
    let res;
    try {
      res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}${pathname}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      throw new HttpError(502, ERROR_CODES.UPGRADE_HELPER_ERROR, `Host-Upgrade-Helper nicht erreichbar: ${err.message}`);
    }
    let data = {};
    try { data = await res.json(); } catch { data = {}; }
    if (!res.ok) {
      const code = res.status === 409 ? ERROR_CODES.UPGRADE_IN_PROGRESS : ERROR_CODES.UPGRADE_HELPER_ERROR;
      throw new HttpError(res.status === 409 ? 409 : 502, code, data.error || `Host-Upgrade-Helper HTTP ${res.status}`);
    }
    return data;
  }

  return {
    enabled,
    start: ({ to, mode }) => request('POST', '/apply', { to, mode }),
    backup: ({ mode, backupDir }) => request('POST', '/backup', { mode, backupDir }),
    status: () => request('GET', '/status'),
  };
}

module.exports = { createUpgradeClient };
