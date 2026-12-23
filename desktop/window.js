'use strict';

const { BrowserWindow, shell, screen, Menu } = require('electron');
const path = require('path');
const { WIN_FILE, loadJson, saveJson, getServerUrl } = require('./config');

const PRELOAD_FILE = path.join(__dirname, 'preload.js');
const CONNECT_FILE = path.join(__dirname, 'connect.html');

let mainWin = null;

function isAllowedOrigin(targetUrl) {
  if (targetUrl.startsWith('file:')) return true;
  const serverUrl = getServerUrl();
  if (!serverUrl) return false;
  try {
    return new URL(targetUrl).origin === new URL(serverUrl).origin;
  } catch {
    return false;
  }
}

function saveWinState(win) {
  saveJson(WIN_FILE(), {
    maximized: win.isMaximized(),
    bounds: win.getNormalBounds(),
  });
}

function createWindow() {
  const state = loadJson(WIN_FILE());
  const wa = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: (state.bounds && state.bounds.width) || Math.max(1150, Math.min(1700, Math.round(wa.width * 0.92))),
    height: (state.bounds && state.bounds.height) || Math.max(780, Math.round(wa.height * 0.94)),
    x: state.bounds ? state.bounds.x : undefined,
    y: state.bounds ? state.bounds.y : undefined,
    minWidth: 980,
    minHeight: 640,
    title: 'Ledgerhearth',
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#1a1c22', symbolColor: '#d7dade', height: 34 } } : {}),
    backgroundColor: '#f4f2ee',
    webPreferences: {
      preload: PRELOAD_FILE,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  Menu.setApplicationMenu(null);
  if (!state.bounds || state.maximized) win.maximize();

  let stateTimer = null;
  const queueSave = () => {
    clearTimeout(stateTimer);
    stateTimer = setTimeout(() => saveWinState(win), 400);
  };
  win.on('resize', queueSave);
  win.on('move', queueSave);
  win.on('maximize', queueSave);
  win.on('unmaximize', queueSave);
  win.on('close', () => { clearTimeout(stateTimer); saveWinState(win); });

  const serverUrl = getServerUrl();
  if (serverUrl) {
    win.loadURL(serverUrl);
  } else {
    win.loadFile(CONNECT_FILE);
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (isAllowedOrigin(url)) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  mainWin = win;
  return win;
}

function getMainWindow() { return mainWin; }

module.exports = { createWindow, getMainWindow, isAllowedOrigin, saveWinState, CONNECT_FILE };
