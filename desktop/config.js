'use strict';

const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { getEnv } = require('../server/config/env');

const WIN_FILE = () => path.join(app.getPath('userData'), 'window.json');
const CONFIG_FILE = () => path.join(app.getPath('userData'), 'config.json');

/** Keeps the existing Electron settings directory after the package rename. */
function useLegacyUserDataPath() {
  app.setPath('userData', path.join(app.getPath('appData'), 'mytodos'));
}

function loadJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
}

function saveJson(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(obj, null, 2));
  } catch {}
}

function normalizeServerUrl(raw) {
  const u = new URL(String(raw || '').trim());
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Nur http:// oder https:// URLs erlaubt');
  }
  return u.origin;
}

function getServerUrl() {
  const configuredUrl = getEnv('MYTODOS_URL');
  if (configuredUrl) {
    try { return normalizeServerUrl(configuredUrl); } catch {}
  }
  const cfg = loadJson(CONFIG_FILE());
  if (cfg.serverUrl) {
    try { return normalizeServerUrl(cfg.serverUrl); } catch {}
  }
  return '';
}

module.exports = { WIN_FILE, CONFIG_FILE, loadJson, saveJson, normalizeServerUrl, getServerUrl, useLegacyUserDataPath };
