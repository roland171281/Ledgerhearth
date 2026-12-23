'use strict';

const { getEnv } = require('../server/config/env');

const API_URL = String(getEnv('MYTODOS_API_URL') || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const API_TOKEN = String(getEnv('MYTODOS_API_TOKEN') || '').trim();

const LISTS = ['inbox', 'working', 'backlog', 'waiting', 'done'];
const LIST_NAMES = { inbox: 'INBOX', working: 'WORKING ON', backlog: 'BACKLOG', waiting: 'WAITING', done: 'DONE' };

const todayStr = () => localDateStr(new Date());
function localDateStr(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function normTags(tags) {
  if (!tags) return [];
  const arr = Array.isArray(tags) ? tags : String(tags).split(',');
  return arr.map((s) => s.trim()).filter(Boolean);
}

/** Build an API client for one user/token. Used by stdio and remote MCP. */
function createApiClient({ baseUrl = API_URL, token = API_TOKEN } = {}) {
  const url = String(baseUrl || API_URL).replace(/\/+$/, '');
  const bearer = String(token || '').trim();

  async function api(method, path, body) {
    if (!bearer) {
      throw new Error('LEDGERHEARTH_API_TOKEN (oder MYTODOS_API_TOKEN) ist nicht gesetzt (Token in der App unter "Konto" erzeugen).');
    }
    const headers = { Authorization: `Bearer ${bearer}` };
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(url + path, { method, headers, body: payload });
    const text = await res.text();
    let json = {};
    if (text) {
      try { json = JSON.parse(text); } catch { json = { error: text }; }
    }
    if (!res.ok) {
      const err = new Error(json.error || `API-Fehler HTTP ${res.status}`);
      err.status = res.status;
      err.code = json.code || null;
      err.data = json;
      throw err;
    }
    return json;
  }

  return { baseUrl: url, token: bearer, api };
}

const defaultClient = createApiClient();
const api = defaultClient.api;

module.exports = {
  API_URL, API_TOKEN, LISTS, LIST_NAMES, todayStr, localDateStr, normTags,
  api, createApiClient,
};
