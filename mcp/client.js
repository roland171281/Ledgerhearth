'use strict';

const API_URL = String(process.env.MYTODOS_API_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const API_TOKEN = String(process.env.MYTODOS_API_TOKEN || '').trim();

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

async function api(method, path, body) {
  if (!API_TOKEN) {
    throw new Error('MYTODOS_API_TOKEN ist nicht gesetzt (Token in der App unter "Konto" erzeugen).');
  }
  const headers = { Authorization: `Bearer ${API_TOKEN}` };
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(API_URL + path, { method, headers, body: payload });
  const text = await res.text();
  let json = {};
  if (text) {
    try { json = JSON.parse(text); } catch { json = { error: text }; }
  }
  if (!res.ok) {
    throw new Error(json.error || `API-Fehler HTTP ${res.status}`);
  }
  return json;
}


module.exports = { API_URL, API_TOKEN, LISTS, LIST_NAMES, todayStr, localDateStr, normTags, api };
