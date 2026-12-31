'use strict';

/**
 * Image upload and screenshot clipboard polling helpers used by the editor.
 */

import { api } from '../../core/api.js';

let shotPoll = null;

async function insertImageFile(file, insert, getProjectId = null, getTaskId = null) {
  const dataUrl = await new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.readAsDataURL(file);
  });
  const [meta, b64] = dataUrl.split(',');
  const mime = meta.match(/data:(.*?);/)[1];
  const saved = await api.saveImage(
    mime, b64, file.name,
    getProjectId ? getProjectId() : null,
    getTaskId ? getTaskId() : null,
  );
  insert(imageMarkup(saved));
}

/* Screenshot button: starts the system capture tool (in Electron) and then inserts the
   new clipboard image at the cursor. In the browser via URL scheme
   (Windows: ms-screenclip:, Linux: mytodos-shot:, override via localStorage
   'mytodos-shot-scheme'); without a scheme: insert an existing image immediately,
   otherwise wait up to 15 s. */
async function readClipboardShot() {
  try {
    if (window.electronBridge?.readClipboardImage) return await window.electronBridge.readClipboardImage();
    return (await api.readClipboardImage?.()) || null;
  } catch { return null; }
}

async function uploadAndInsertShot(img, insert, projectId = null, taskId = null) {
  const saved = await api.saveImage(img.mime, img.base64, img.filename || 'screenshot.png', projectId, taskId);
  insert?.(imageMarkup(saved));
}

function imageMarkup(saved) {
  const src = (saved.url.startsWith('/') || saved.url.startsWith('http') || saved.url.startsWith('appimg:'))
    ? saved.url : ('appimg:///' + saved.url);
  const dimensions = Number.isSafeInteger(saved.width) && Number.isSafeInteger(saved.height)
    ? ` width="${saved.width}" height="${saved.height}"` : '';
  return `<img src="${src}"${dimensions}><br>`;
}

/* Browser: start the capture tool via a registered URL scheme (the browser may ask first) */
function launchScreenshotViaScheme() {
  const url = /Windows/i.test(navigator.userAgent)
    ? 'ms-screenclip:'
    : (localStorage.getItem('mytodos-shot-scheme') || 'mytodos-shot:');
  if (!url) return false;
  try {
    const a = document.createElement('a');
    a.href = url;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  } catch { return false; }
}

/* Waits until an image matching accepted(sig) is in the clipboard, then inserts it */
function waitForShot(accepted, insert, timeoutMs, projectId = null, taskId = null) {
  return new Promise((resolve) => {
    const started = Date.now();
    const id = setInterval(async () => {
      const img = await readClipboardShot();
      if (img && accepted(img.sig || '')) {
        clearInterval(id); if (shotPoll === id) shotPoll = null;
        try { await uploadAndInsertShot(img, insert, projectId, taskId); } catch (err) { console.error('[screenshot]', err); }
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(id); if (shotPoll === id) shotPoll = null;
        resolve();
      }
    }, 500);
    shotPoll = id;
  });
}

function isShotBusy() {
  return shotPoll !== null;
}

export {
  insertImageFile, readClipboardShot, uploadAndInsertShot,
  launchScreenshotViaScheme, waitForShot, isShotBusy,
};
