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
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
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
