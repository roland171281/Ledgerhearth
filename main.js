const { app, BrowserWindow, shell, screen, Menu, ipcMain, clipboard } = require('electron');
const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const WIN_FILE = () => path.join(app.getPath('userData'), 'window.json');
const CONFIG_FILE = () => path.join(app.getPath('userData'), 'config.json');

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
  if (process.env.MYTODOS_URL) {
    try { return normalizeServerUrl(process.env.MYTODOS_URL); } catch {}
  }
  const cfg = loadJson(CONFIG_FILE());
  if (cfg.serverUrl) {
    try { return normalizeServerUrl(cfg.serverUrl); } catch {}
  }
  return '';
}

function saveWinState(win) {
  saveJson(WIN_FILE(), {
    maximized: win.isMaximized(),
    bounds: win.getNormalBounds(),
  });
}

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
    title: 'myTODOs',
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#1a1c22', symbolColor: '#d7dade', height: 34 } } : {}),
    backgroundColor: '#f4f2ee',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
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
    win.loadFile('connect.html');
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

app.whenReady().then(() => {
  ipcMain.handle('open-external', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
    return true;
  });

  // Screenshot-Unterstützung: Bild aus der Zwischenablage lesen (ohne Permission-Prompt)
  ipcMain.handle('read-clipboard-image', () => {
    const img = clipboard.readImage();
    if (img.isEmpty()) return null;
    const base64 = img.toPNG().toString('base64');
    return {
      mime: 'image/png',
      base64,
      filename: `screenshot-${Date.now()}.png`,
      // Signatur, um veraltete Screenshots zu erkennen (nur "neue" Bilder einfügen)
      sig: String(base64.length) + ':' + base64.slice(-32),
    };
  });

  // Screenshot-Tool des Systems starten (der Button wartet danach aufs neue Bild in der Zwischenablage).
  // Optional ueberschreibbar: Umgebungsvariable MYTODOS_SCREENSHOT_CMD (wird via Shell ausgefuehrt).
  ipcMain.handle('launch-screenshot', async () => {
    const custom = (process.env.MYTODOS_SCREENSHOT_CMD || '').trim();
    if (custom) {
      spawn(process.platform === 'win32' ? 'cmd.exe' : 'sh',
        process.platform === 'win32' ? ['/d', '/s', '/c', custom] : ['-c', custom],
        { detached: true, stdio: 'ignore' }).unref();
      return true;
    }
    if (process.platform === 'win32') {
      // Snipping-Tool im Bereichsmodus (dieselbe UI wie Win+Shift+S)
      spawn('cmd.exe', ['/d', '/s', '/c', 'start', '', 'ms-screenclip:'], { detached: true, stdio: 'ignore' }).unref();
      return true;
    }
    if (process.platform === 'darwin') {
      spawn('screencapture', ['-i', '-c'], { detached: true, stdio: 'ignore' }).unref(); // Auswahl -> Zwischenablage
      return true;
    }
    // Linux: passendes Tool je nach Desktop-Umgebung, dann generische Fallbacks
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
    if (mainWin && !mainWin.isDestroyed()) mainWin.loadURL(clean);
    return clean;
  });
  ipcMain.handle('config:open-connect', () => {
    if (mainWin && !mainWin.isDestroyed()) mainWin.loadFile('connect.html');
    return true;
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
