const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const { setupIpc, watchData, DATA_DIR, DATA_FILE } = require('./ipc');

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

  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    title: 'myTODOs',
    backgroundColor: '#f4f2ee',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile('index.html');
  // win.webContents.openDevTools();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
