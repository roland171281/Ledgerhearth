'use strict';

const { ipcMain, shell, clipboard, BrowserWindow } = require('electron');
const { spawn, execSync } = require('child_process');
const path = require('path');
const { CONFIG_FILE, normalizeServerUrl, saveJson, getServerUrl } = require('./config');
const { getMainWindow, CONNECT_FILE } = require('./window');
const { getEnv } = require('../server/config/env');

function registerIpc() {
  ipcMain.handle('open-external', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
    return true;
  });

  // Screenshot support: read image from clipboard (without permission prompt)
  ipcMain.handle('read-clipboard-image', () => {
    const img = clipboard.readImage();
    if (img.isEmpty()) return null;
    const base64 = img.toPNG().toString('base64');
    return {
      mime: 'image/png',
      base64,
      filename: `screenshot-${Date.now()}.png`,
      // Signature to detect stale screenshots (only insert "new" images)
      sig: String(base64.length) + ':' + base64.slice(-32),
    };
  });

  // Start the system screenshot tool (the button then waits for a new image in the clipboard).
  // Optionally overridable: MYTODOS_SCREENSHOT_CMD environment variable (executed via shell).
  ipcMain.handle('launch-screenshot', async () => {
    const custom = (getEnv('MYTODOS_SCREENSHOT_CMD') || '').trim();
    if (custom) {
      spawn(process.platform === 'win32' ? 'cmd.exe' : 'sh',
        process.platform === 'win32' ? ['/d', '/s', '/c', custom] : ['-c', custom],
        { detached: true, stdio: 'ignore' }).unref();
      return true;
    }
    if (process.platform === 'win32') {
      // Snipping tool in region mode (same UI as Win+Shift+S)
      spawn('cmd.exe', ['/d', '/s', '/c', 'start', '', 'ms-screenclip:'], { detached: true, stdio: 'ignore' }).unref();
      return true;
    }
    if (process.platform === 'darwin') {
      spawn('screencapture', ['-i', '-c'], { detached: true, stdio: 'ignore' }).unref(); // Auswahl -> Zwischenablage
      return true;
    }
    // Linux: suitable tool per desktop environment, then generic fallbacks
    const hasBin = (b) => { try { execSync(`command -v ${b}`, { shell: '/bin/sh', stdio: 'ignore' }); return true; } catch { return false; } };
    const de = (process.env.XDG_CURRENT_DESKTOP || '').toUpperCase();
    const candidates = [];
    if (de.includes('NIRI')) candidates.push([['niri'], 'niri', ['msg', 'action', 'screenshot']]);
    if (de.includes('GNOME')) candidates.push([['gnome-screenshot'], 'gnome-screenshot', ['-i']]);
    if (de.includes('KDE')) candidates.push([['spectacle'], 'spectacle', ['-r', '-b', '-n', '-c']]);
    if (de.includes('XFCE')) candidates.push([['xfce4-screenshooter'], 'xfce4-screenshooter', ['-r', '-c']]);
    candidates.push(
      [['niri'], 'niri', ['msg', 'action', 'screenshot']],
      [['flameshot'], 'flameshot', ['gui']],
      [['spectacle'], 'spectacle', ['-r', '-b', '-n', '-c']],
      [['gnome-screenshot'], 'gnome-screenshot', ['-i']],
      [['grim', 'wl-copy'], 'sh', ['-c', 'grim -g "$(slurp)" - | wl-copy']],
      [['maim', 'xclip'], 'sh', ['-c', 'maim -s | xclip -selection clipboard -t image/png -i']],
    );
    for (const [bins, cmd, args] of candidates) {
      if (bins.every(hasBin)) {
        spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
        return true;
      }
    }
    return false; // kein Tool gefunden -> UI faellt auf "Bild aus Zwischenablage" zurueck
  });

  ipcMain.handle('titlebar-overlay', (e, opts) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w && typeof w.setTitleBarOverlay === 'function') {
      try { w.setTitleBarOverlay(opts); return true; } catch { return false; }
    }
    return false;
  });

  ipcMain.handle('config:get-server', () => getServerUrl());
  ipcMain.handle('config:set-server', (_e, rawUrl) => {
    const clean = normalizeServerUrl(rawUrl);
    saveJson(CONFIG_FILE(), { serverUrl: clean });
    const win = getMainWindow();
    if (win && !win.isDestroyed()) win.loadURL(clean);
    return clean;
  });
  ipcMain.handle('config:open-connect', () => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) win.loadFile(CONNECT_FILE);
    return true;
  });
}

module.exports = { registerIpc };
