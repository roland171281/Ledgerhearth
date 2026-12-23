'use strict';

// Electron smoke test: loads the real window/preload and checks navigation guards.
// Run it through xvfb on headless Linux:
//   xvfb-run -a ./node_modules/electron/dist/electron tests/desktop.smoke.js --no-sandbox
const { app, shell } = require('electron');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { registerIpc } = require('../desktop/ipc');
const { createWindow } = require('../desktop/window');
const { useLegacyUserDataPath, getServerUrl } = require('../desktop/config');

const appDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledgerhearth-desktop-'));
app.setPath('appData', appDataDir);
const legacyUserDataDir = path.join(appDataDir, 'mytodos');
fs.mkdirSync(legacyUserDataDir, { recursive: true });
fs.writeFileSync(path.join(legacyUserDataDir, 'window.json'), JSON.stringify({
  maximized: false,
  bounds: { x: 10, y: 30, width: 1000, height: 620 },
}));
useLegacyUserDataPath();
const externalUrls = [];
shell.openExternal = async (url) => { externalUrls.push(url); };

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-sandbox');

const timeout = setTimeout(() => {
  console.error('Desktop smoke test timed out');
  app.exit(1);
}, 15000);

app.whenReady().then(async () => {
  const server = http.createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><title>Ledgerhearth desktop smoke</title>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  fs.writeFileSync(path.join(app.getPath('userData'), 'config.json'), JSON.stringify({ serverUrl: origin }));
  registerIpc();
  const win = createWindow();

  try {
    const title = await win.webContents.executeJavaScript('document.title');
    const bridge = await win.webContents.executeJavaScript('typeof window.electronBridge');
    if (!title.includes('Ledgerhearth')) throw new Error(`Unexpected title: ${title}`);
    if (app.getPath('userData') !== path.join(appDataDir, 'mytodos') || getServerUrl() !== origin) {
      throw new Error('Legacy desktop settings are not loaded');
    }
    const bounds = win.getBounds();
    if (Math.abs(bounds.x - 10) > 2 || Math.abs(bounds.y - 30) > 2
      || bounds.width !== 1000 || bounds.height !== 620) {
      throw new Error(`Saved legacy window bounds were not restored: ${JSON.stringify(bounds)}`);
    }
    if (bridge !== 'object') throw new Error(`Preload bridge missing: ${bridge}`);

    const sameOrigin = { prevented: false, preventDefault() { this.prevented = true; } };
    win.webContents.emit('will-navigate', sameOrigin, `${origin}/same-origin`);
    if (sameOrigin.prevented) throw new Error('Same-origin navigation was blocked');

    const crossOrigin = { prevented: false, preventDefault() { this.prevented = true; } };
    win.webContents.emit('will-navigate', crossOrigin, 'https://outside.example/path');
    if (!crossOrigin.prevented || externalUrls.at(-1) !== 'https://outside.example/path') {
      throw new Error('Cross-origin navigation was not blocked and handed to the external browser');
    }

    const unsupportedProtocol = { prevented: false, preventDefault() { this.prevented = true; } };
    win.webContents.emit('will-navigate', unsupportedProtocol, 'javascript:alert(1)');
    if (!unsupportedProtocol.prevented || externalUrls.length !== 1) {
      throw new Error('Unsupported navigation protocol was not blocked');
    }

    await win.webContents.executeJavaScript('window.electronBridge.openExternal("javascript:alert(2)")');
    if (externalUrls.length !== 1) throw new Error('IPC opened an unsupported external protocol');

    clearTimeout(timeout);
    console.log(`Desktop smoke OK: ${title}; navigation and IPC guards passed`);
    server.close();
    win.close();
    const savedState = JSON.parse(fs.readFileSync(path.join(legacyUserDataDir, 'window.json'), 'utf8'));
    if (savedState.bounds.width !== 1000 || savedState.bounds.height !== 620 || savedState.maximized) {
      throw new Error(`Window state was not preserved: ${JSON.stringify(savedState)}`);
    }
    fs.rmSync(appDataDir, { recursive: true, force: true });
    app.exit(0);
  } catch (err) {
    clearTimeout(timeout);
    console.error(err);
    server.close();
    win.close();
    fs.rmSync(appDataDir, { recursive: true, force: true });
    app.exit(1);
  }
});
