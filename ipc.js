// Gemeinsame IPC-Handler + Datenspeicher für main.js und Tests
const { ipcMain, protocol, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, 'data');
const ATTACH_DIR = path.join(DATA_DIR, 'attachments');
const DATA_FILE = path.join(DATA_DIR, 'data.json');

function ensureDirs() {
  fs.mkdirSync(ATTACH_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify({ tasks: [], days: {} }, null, 2));
  }
}

let lastWritten = null;

function setupIpc() {
  ensureDirs();

  // Bilder aus attachments/ unter appimg:// bereitstellen
  protocol.handle('appimg', (request) => {
    const u = new URL(request.url);
    // appimg:///name.png -> pathname; appimg://name.png -> hostname
    const name = decodeURIComponent(u.pathname.replace(/^\/+/, '') || u.hostname);
    const safe = path.basename(name); // Pfad-Tricks verhindern
    const file = path.join(ATTACH_DIR, safe);
    if (!fs.existsSync(file)) return new Response('Not found', { status: 404 });
    const ext = path.extname(safe).toLowerCase();
    const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream';
    return new Response(fs.readFileSync(file), { headers: { 'content-type': mime } });
  });

  ipcMain.handle('data:load', () => fs.readFileSync(DATA_FILE, 'utf8'));

  ipcMain.handle('data:save', (_e, json) => {
    lastWritten = json;
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, json);
    fs.renameSync(tmp, DATA_FILE);
    return true;
  });

  // Link im Standardbrowser öffnen (nur http/https)
  ipcMain.handle('open-external', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
    return true;
  });

  // Fenster-Overlay-Farben (Windows) an Theme anpassen
  ipcMain.handle('titlebar-overlay', (e, opts) => {
    const { BrowserWindow } = require('electron');
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w && typeof w.setTitleBarOverlay === 'function') {
      try { w.setTitleBarOverlay(opts); return true; } catch { return false; }
    }
    return false;
  });

  // Bild speichern: { mime, base64 } -> Dateiname
  ipcMain.handle('img:save', (_e, { mime, base64 }) => {
    const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg' }[mime] || '.png';
    const name = 'img-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + ext;
    fs.writeFileSync(path.join(ATTACH_DIR, name), Buffer.from(base64, 'base64'));
    return name;
  });
}

module.exports = { setupIpc, watchData, DATA_DIR, ATTACH_DIR, DATA_FILE };

// Beobachtet data.json und ruft onChange() bei externen Änderungen auf
// (eigene Saves durch die App werden ignoriert).
function watchData(onChange) {
  let timer = null;
  fs.watch(DATA_DIR, (_event, filename) => {
    if (filename !== 'data.json') return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      let cur = null;
      try { cur = fs.readFileSync(DATA_FILE, 'utf8'); } catch { return; }
      if (cur === lastWritten) return;
      lastWritten = cur;
      onChange();
    }, 250);
  });
}
