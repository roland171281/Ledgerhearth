'use strict';

/**
 * Rich editor module: images
 */

export function installImages(__ctx) {
  
  
    function pickImage() {
      const file = __ctx.wrap.querySelector('input[type=file]');
      file.onchange = async () => {
        // Like paste/drop: insert the image into the editor at the saved cursor
        if (file.files[0]) await __ctx.insertImageFile(file.files[0], (html) => { __ctx.ensureHistoryBase(); __ctx.restoreSel(true); document.execCommand('insertHTML', false, html); __ctx.setHtml(__ctx.currentHtml()); __ctx.commitHistory(); }, __ctx.getProjectId, __ctx.getTaskId);
        file.value = '';
      };
      __ctx.saveSel();
      file.click();
    }
  
  
    async function startScreenshot() {
      if (__ctx.shotBusy || __ctx.shotPoll) return; // es läuft schon ein Warten auf einen Screenshot
      __ctx.shotBusy = true;
      const insert = (html) => { __ctx.ensureHistoryBase(); __ctx.ed.focus(); __ctx.restoreSel(true); document.execCommand('insertHTML', false, html); __ctx.setHtml(__ctx.currentHtml()); __ctx.commitHistory(); };
      try {
        const before = await __ctx.readClipboardShot();
        let launched = false;
        try { launched = !!(await window.electronBridge?.launchScreenshot?.()); } catch {}
        if (!launched) launched = __ctx.launchScreenshotViaScheme(); // Browser-Fallback über URL-Schema
        const projectId = __ctx.getProjectId ? __ctx.getProjectId() : null;
        const taskId = __ctx.getTaskId ? __ctx.getTaskId() : null;
        if (launched) {
          // Tool started: wait until a NEW image (different signature) lands in the clipboard
          await __ctx.waitForShot((sig) => sig !== (before?.sig || ''), insert, 60000, projectId, taskId);
        } else if (before) {
          await __ctx.uploadAndInsertShot(before, insert, projectId, taskId);
        } else {
          // No tool available and no image yet: wait until one appears (e.g. the user takes a screenshot now)
          await __ctx.waitForShot(() => true, insert, 15000, projectId, taskId);
        }
      } finally {
        __ctx.shotBusy = false;
      }
    }

  return { pickImage, startScreenshot };
}
