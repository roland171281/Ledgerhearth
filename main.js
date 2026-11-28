const { app, BrowserWindow, shell, screen, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { setupIpc, watchData, DATA_DIR, DATA_FILE } = require('./ipc');

// Fensterzustand (Größe/Position/maximiert) pro Maschine in userData speichern
const WIN_FILE = () => path.join(app.getPath('userData'), 'window.json');
function loadWinState() {
  try { return JSON.parse(fs.readFileSync(WIN_FILE(), 'utf8')); } catch { return {}; }
}
function saveWinState(win) {
  try {
    fs.mkdirSync(path.dirname(WIN_FILE()), { recursive: true });
    fs.writeFileSync(WIN_FILE(), JSON.stringify({
      maximized: win.isMaximized(),
      bounds: win.getNormalBounds(),
    }, null, 2));
  } catch {}
}

app.whenReady().then(() => {
  setupIpc();

  // Externe Änderungen an data.json (z.B. durch den MCP-Server) → GUI aktualisieren.
  // Eigene Saves werden ignoriert (Vergleich mit letztem geschriebenen Inhalt).
  let watchTimer = null;
  watchData(() => {
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('data:changed');
    }
  });

  // Fenstergröße: gespeicherten Zustand nutzen, sonst an die Arbeitsfläche anpassen und maximiert starten
  const state = loadWinState();
  const wa = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: (state.bounds && state.bounds.width) || Math.max(1150, Math.min(1700, Math.round(wa.width * 0.92))),
    height: (state.bounds && state.bounds.height) || Math.max(780, Math.round(wa.height * 0.94)),
    x: state.bounds ? state.bounds.x : undefined,
    y: state.bounds ? state.bounds.y : undefined,
    minWidth: 980,
    minHeight: 640,
    title: 'myTODOs',
    // Windows: Titelleiste ausblenden, nativer Fenster-Buttons-Overlay bleibt (Min/Max/Close)
    // Farben werden beim Theme-Wechsel aus dem Renderer via setTitleBarOverlay gesetzt
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#1a1c22', symbolColor: '#d7dade', height: 34 } } : {}),
    backgroundColor: '#f4f2ee',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  Menu.setApplicationMenu(null); // keine File/Edit/View-Menüleiste

  if (!state.bounds || state.maximized) win.maximize(); // erster Start: maximiert

  // Zustand merken (entprellt; userData, nicht data/ -> keine Sync/Watcher-Konflikte)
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
  win.loadFile('index.html');
  // Links (target=_blank / window.open) immer im Standardbrowser öffnen
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:')) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });
  // win.webContents.openDevTools();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
