'use strict';

// Minimal Electron smoke test: loads the connect dialog with the real preload
// bridge. Run it through xvfb on headless Linux:
//   xvfb-run -a ./node_modules/electron/dist/electron tests/desktop.smoke.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { registerIpc } = require('../desktop/ipc');
const { useLegacyUserDataPath, getServerUrl } = require('../desktop/config');

const appDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledgerhearth-desktop-'));
delete process.env.MYTODOS_URL;
app.setPath('appData', appDataDir);
useLegacyUserDataPath();
fs.mkdirSync(app.getPath('userData'), { recursive: true });
fs.writeFileSync(path.join(app.getPath('userData'), 'config.json'), JSON.stringify({ serverUrl: 'http://127.0.0.1:3105' }));

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-sandbox');

const timeout = setTimeout(() => {
  console.error('Desktop smoke test timed out');
  app.exit(1);
}, 15000);

app.whenReady().then(async () => {
  registerIpc();
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'desktop', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  try {
    await win.loadFile(path.join(__dirname, '..', 'desktop', 'connect.html'));
    const title = await win.webContents.executeJavaScript('document.title');
    const bridge = await win.webContents.executeJavaScript('typeof window.electronBridge');
    if (!title.includes('Ledgerhearth')) throw new Error(`Unexpected title: ${title}`);
    if (app.getPath('userData') !== path.join(appDataDir, 'mytodos') || getServerUrl() !== 'http://127.0.0.1:3105') {
      throw new Error('Legacy desktop settings are not loaded');
    }
    if (bridge !== 'object') throw new Error(`Preload bridge missing: ${bridge}`);
    clearTimeout(timeout);
    fs.rmSync(appDataDir, { recursive: true, force: true });
    console.log(`Desktop smoke OK: ${title} (bridge=${bridge})`);
    app.exit(0);
  } catch (err) {
    clearTimeout(timeout);
    fs.rmSync(appDataDir, { recursive: true, force: true });
    console.error(err);
    app.exit(1);
  }
});
