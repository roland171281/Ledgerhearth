'use strict';

import { api } from '../core/api.js';
import { iconSvg } from '../core/icons.js';
import { tr } from '../core/format.js';

// Active selectionchange listener of the currently mounted editor.
let selHandler = null;

/* ---------- Editor (contenteditable) ---------- */
/* Is a screenshot clipboard poll currently running? (prevents double starts) */
let shotPoll = null;

function buildEditor(wrap, getHtml, setHtml) {
  wrap.innerHTML = `
    <div class="toolbar">
      <button data-cmd="bold" title="${tr('Fett')}"><b>B</b></button>
      <button data-cmd="italic" title="${tr('Kursiv')}"><i>I</i></button>
      <button data-cmd="underline" title="${tr('Unterstrichen')}"><u>U</u></button>
      <button data-cmd="insertUnorderedList" title="${tr('Aufzählung')}">• ${tr('Liste')}</button>
      <button data-cmd="insertOrderedList" title="${tr('nummerierte Liste')}">1. ${tr('Liste')}</button>
      <button data-block="checklist" title="${tr('Checkliste')}">${iconSvg('list-checks', 'icon-accent button-icon')} Check</button>
      <button data-block="h2" title="${tr('Überschrift (an/aus)')}">H2</button>
      <button data-act="link" title="${tr('Link einfügen (https://…)')}">${iconSvg('link', 'icon-accent button-icon')} Link</button>
      <button data-act="image" title="${tr('Bild einfügen')}">${iconSvg('image', 'icon-accent button-icon')} Bild</button>
      <button data-act="shot" title="${tr('Startet das Screenshot-Tool des Systems und fügt das neue Bild am Cursor ein. Unter Windows öffnet sich das Snipping-Overlay (Win+Shift+S-UI); unter Linux das Capture-Tool (gnome-screenshot/spectacle/flameshot/grim – überschreibbar mit MYTODOS_SCREENSHOT_CMD)')}">${iconSvg('camera', 'icon-accent button-icon')} Screenshot</button>
    </div>
    <div class="editor" contenteditable="true"></div>
    <input type="file" accept="image/*" style="display:none" />
  `;
  const ed = wrap.querySelector('.editor');
  ed.innerHTML = getHtml() || '';
  // Keep a width attribute as a fallback for browsers that drop inline styles
  // when an image is moved inside the contenteditable.
  for (const img of ed.querySelectorAll('img')) {
    const w = img.style.width;
    if (/^\d+px$/.test(w)) img.setAttribute('width', String(parseInt(w, 10)));
  }

  // Image size: click an image -> selection frame + handle in the bottom right, drag dynamically;
  // Frame/handle are floating overlays (they do not pollute the note HTML); width (px) stays in the HTML.
  // Pixel width keeps the image stable when the editor changes width (notes maximize/minimize).
  let imgHandle = null, imgFrame = null, imgCur = null, imgDrag = null, imgLayer = null;
  let moveCandidate = null, moveGhost = null; // custom image move (no native image drag)
  let clipboardImage = null; // width/dimensions of the image copied with Ctrl+C/X
  const hideImgHandle = () => {
    if (imgLayer) { imgLayer.remove(); imgLayer = null; }
    imgHandle = null;
    imgFrame = null;
    imgCur = null;
  };
  const positionImgHandle = () => {
    if (!imgHandle || !imgLayer || !imgCur || !imgCur.isConnected) return;
    // The layer covers only the visible editor viewport. Clipping the frame and
    // handle here keeps them inside the input area even for oversized images.
    const er = ed.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    imgLayer.style.left = (er.left - wr.left) + 'px';
    imgLayer.style.top = (er.top - wr.top) + 'px';
    imgLayer.style.width = er.width + 'px';
    imgLayer.style.height = er.height + 'px';
    const lr = imgLayer.getBoundingClientRect(), ir = imgCur.getBoundingClientRect();
    // Keep the handle fully inside the visible editor area (the layer clips
    // the frame, but the handle must stay reachable).
    const hs = 14;
    const hx = Math.max(0, Math.min(er.width - hs, ir.right - lr.left - hs - 2));
    const hy = Math.max(0, Math.min(er.height - hs, ir.bottom - lr.top - hs - 2));
    imgHandle.style.left = hx + 'px';
    imgHandle.style.top = hy + 'px';
    imgFrame.style.left = (ir.left - lr.left - 3) + 'px';
    imgFrame.style.top = (ir.top - lr.top - 3) + 'px';
    imgFrame.style.width = (ir.width + 4) + 'px';
    imgFrame.style.height = (ir.height + 4) + 'px';
  };
  const selectImg = (img) => {
    if (getComputedStyle(wrap).position === 'static') wrap.style.position = 'relative';
    imgCur = img;
    if (!imgHandle) {
      imgLayer = document.createElement('div');
      imgLayer.className = 'img-frame-layer';
      wrap.appendChild(imgLayer);
      imgFrame = document.createElement('div');
      imgFrame.className = 'img-frame';
      imgLayer.appendChild(imgFrame);
      imgHandle = document.createElement('div');
      imgHandle.className = 'img-handle';
      imgHandle.title = tr('Ziehen zum Ändern der Bildgröße');
      imgHandle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!imgCur || !imgCur.isConnected) return;
        const ir = imgCur.getBoundingClientRect();
        imgDrag = { startX: e.clientX, startW: ir.width, maxW: ed.getBoundingClientRect().width };
        document.body.style.cursor = 'nwse-resize';
      });
      imgLayer.appendChild(imgHandle);
    }
    positionImgHandle();
  };
  const cancelImageMove = () => {
    if (moveGhost) { moveGhost.remove(); moveGhost = null; }
    if (moveCandidate?.img) moveCandidate.img.style.opacity = '';
    moveCandidate = null;
  };

  const beginImageMove = (e) => {
    if (!moveCandidate || moveCandidate.started) return;
    if (Math.hypot(e.clientX - moveCandidate.startX, e.clientY - moveCandidate.startY) < 6) return;
    const img = moveCandidate.img;
    const ir = img.getBoundingClientRect();
    moveCandidate.started = true;
    moveCandidate.html = img.outerHTML;
    moveCandidate.offsetX = moveCandidate.startX - ir.left;
    moveCandidate.offsetY = moveCandidate.startY - ir.top;
    moveGhost = img.cloneNode(true);
    moveGhost.removeAttribute('id');
    moveGhost.style.cssText = `position:fixed;left:${ir.left}px;top:${ir.top}px;width:${ir.width}px;height:auto;max-width:none;margin:0;opacity:.72;pointer-events:none;z-index:10000;`;
    document.body.appendChild(moveGhost);
    img.style.opacity = '.35';
    hideImgHandle();
  };

  const finishImageMove = (e) => {
    if (!moveCandidate) return;
    const candidate = moveCandidate;
    moveCandidate = null;
    if (moveGhost) { moveGhost.remove(); moveGhost = null; }
    if (!candidate.started) return;
    candidate.img.style.opacity = '';
    const range = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
    if (!range || !ed.contains(range.startContainer)) return;
    const inserted = insertHtmlAtPoint(candidate.html, e.clientX, e.clientY);
    if (candidate.img.isConnected) candidate.img.remove();
    setHtml(ed.innerHTML);
    if (inserted && inserted.nodeType === 1 && inserted.tagName === 'IMG') selectImg(inserted);
  };

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => positionImgHandle());
    ro.observe(ed);
    ro.observe(wrap);
  }

  document.addEventListener('mousemove', (e) => {
    if (imgDrag) {
      if (!imgCur || !imgCur.isConnected) return;
      const px = Math.min(imgDrag.maxW, Math.max(24, Math.round(imgDrag.startW + e.clientX - imgDrag.startX)));
      imgCur.style.width = px + 'px';
      imgCur.setAttribute('width', String(px)); // fallback if a browser drops inline styles while moving
      positionImgHandle();
      return;
    }
    if (!moveCandidate) return;
    if (!moveCandidate.started) beginImageMove(e);
    if (!moveCandidate.started || !moveGhost) return;
    moveGhost.style.left = (e.clientX - moveCandidate.offsetX) + 'px';
    moveGhost.style.top = (e.clientY - moveCandidate.offsetY) + 'px';
    const er = ed.getBoundingClientRect();
    if (e.clientY > er.bottom - 24) ed.scrollTop += 12;
    else if (e.clientY < er.top + 24) ed.scrollTop -= 12;
  });
  document.addEventListener('mouseup', (e) => {
    if (imgDrag) {
      imgDrag = null;
      document.body.style.cursor = '';
      setHtml(ed.innerHTML); // Breite persistent speichern
      return;
    }
    finishImageMove(e);
  });
  window.addEventListener('blur', cancelImageMove);
  wrap.addEventListener('scroll', positionImgHandle, true);
  ed.addEventListener('click', (e) => {
    const img = e.target.closest && e.target.closest('img');
    if (img && ed.contains(img)) selectImg(img); else hideImgHandle();
  });
  ed.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const img = e.target.closest && e.target.closest('img');
    if (!img || !ed.contains(img)) return;
    // Disable native image drag entirely. It re-inserts clones (often after a
    // delay and without the width); the pointer-based move below is predictable.
    e.preventDefault();
    ed.focus();
    selectImg(img);
    const ir = img.getBoundingClientRect();
    moveCandidate = {
      img,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - ir.left,
      offsetY: e.clientY - ir.top,
      started: false,
      html: img.outerHTML,
    };
  });
  // Remove the frame/handle as soon as the selected image disappears from the editor
  // (e.g. Backspace/Delete, content swap via setHtml)
  const repositionImgHandleSoon = () => {
    if (!imgCur) return;
    requestAnimationFrame(() => positionImgHandle());
  };
  ed.addEventListener('input', repositionImgHandleSoon);
  ed.addEventListener('keyup', repositionImgHandleSoon);
  new MutationObserver(() => {
    if (!imgCur) return;
    if (!imgCur.isConnected) { hideImgHandle(); return; }
    positionImgHandle();
  }).observe(ed, { childList: true, subtree: true });
  // Delete the selected image with Delete/Backspace (Esc clears the selection)
  ed.addEventListener('keydown', (e) => {
    if (!imgCur) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C' || e.key === 'x' || e.key === 'X')) {
      e.preventDefault();
      const img = imgCur;
      const cut = e.key === 'x' || e.key === 'X';
      clipboardImage = {
        width: img.style.width || (img.getAttribute('width') ? img.getAttribute('width') + 'px' : ''),
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
      };
      ed.focus();
      const range = document.createRange();
      range.selectNode(img);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      const ok = document.execCommand(cut ? 'cut' : 'copy');
      if (cut) {
        if (!ok && img.isConnected) img.remove();
        hideImgHandle();
        setHtml(ed.innerHTML);
      } else if (img.isConnected) {
        // Leave the caret after the copied image so Ctrl+V pastes next to it.
        const after = document.createRange();
        after.setStartAfter(img);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
      }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      imgCur.remove();
      hideImgHandle();
      setHtml(ed.innerHTML);
    } else if (e.key === 'Escape') {
      hideImgHandle();
    }
  });

  function insertHtmlAtPoint(html, x, y) {
    let range = null;
    if (document.caretRangeFromPoint) {
      range = document.caretRangeFromPoint(x, y);
    } else if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(x, y);
      if (pos) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
      }
    }
    if (!range || !ed.contains(range.startContainer)) {
      ed.focus();
      range = document.createRange();
      range.selectNodeContents(ed);
      range.collapse(false);
    }
    const frag = range.createContextualFragment(html);
    const last = frag.lastChild;
    range.insertNode(frag);
    if (last) {
      const after = document.createRange();
      after.setStartAfter(last);
      after.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(after);
    }
    return last;
  }

  function placeCaretAtEnd(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  let savedRange = null;
  const selValid = (r) => r && r.startContainer && r.startContainer.isConnected && ed.contains(r.startContainer);
  // Keep the selection up to date (also after a DOM swap in the toggle)
  if (selHandler) document.removeEventListener('selectionchange', selHandler);
  selHandler = () => {
    const s = window.getSelection();
    if (s.rangeCount && selValid(s.getRangeAt(0))) savedRange = s.getRangeAt(0).cloneRange();
  };
  document.addEventListener('selectionchange', selHandler);
  const saveSel = () => {
    const s = window.getSelection();
    if (s.rangeCount && selValid(s.getRangeAt(0))) savedRange = s.getRangeAt(0).cloneRange();
  };
  const restoreSel = () => {
    const s = window.getSelection();
    const cur = s.rangeCount ? s.getRangeAt(0) : null;
    if (selValid(cur)) return; // aktuelle Selektion ist brauchbar, nichts restaurieren
    if (selValid(savedRange)) { s.removeAllRanges(); s.addRange(savedRange); }
  };

  ed.oninput = () => { setHtml(ed.innerHTML); };
  ed.onkeyup = saveSel;
  ed.onmouseup = saveSel;

  // Checklist: clicking an item toggles it
  ed.addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (li && li.parentElement.classList.contains('checklist')) {
      li.classList.toggle('checked');
      setHtml(ed.innerHTML);
    }
  });

  // Toolbar
  for (const btn of wrap.querySelectorAll('.toolbar button')) {
    btn.onmousedown = (e) => e.preventDefault(); // Selection nicht verlieren
    btn.onclick = () => {
      ed.focus();
      restoreSel();
      if (btn.dataset.cmd) {
        document.execCommand(btn.dataset.cmd, false, btn.dataset.value || null);
      } else if (btn.dataset.block === 'h2') {
        // Toggle without execCommand (otherwise Chromium leaves empty heading remnants)
        const sel = window.getSelection();
        const node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
        const block0 = node ? node.closest('h1, h2, h3, h4, h5, h6, p, div') : null;
        const block = (block0 === ed) ? null : block0; // Editor-Container selbst niemals verschlucken!
        if (block && /^H[1-6]$/.test(block.tagName)) {
          const p = document.createElement('p');
          p.innerHTML = block.innerHTML;
          block.replaceWith(p);
          placeCaretAtEnd(p);
        } else if (block && block.tagName !== 'LI') {
          const h2 = document.createElement('h2');
          h2.innerHTML = block.innerHTML;
          block.replaceWith(h2);
          placeCaretAtEnd(h2);
        } else {
          document.execCommand('formatBlock', false, 'h2');
        }
        // Clean up empty heading remnants (they cause large gaps)
        for (const h of ed.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
          if (!h.textContent.trim() && !h.querySelector('img')) h.remove();
        }
      } else if (btn.dataset.block === 'checklist') {
        document.execCommand('insertUnorderedList');
        const sel = window.getSelection();
        let li = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement).closest('li') : null;
        if (li) {
          const ul = li.parentElement;
          ul.classList.add('checklist');
          setHtml(ed.innerHTML);
        }
      } else if (btn.dataset.act === 'link') {
        // Inline URL input (Electron has no window.prompt)
        const oldBar = wrap.querySelector('.link-bar');
        if (oldBar) oldBar.remove();
        const bar = document.createElement('div');
        bar.className = 'link-bar';
        bar.innerHTML = `<input type="text" placeholder="URL (https://…)"><button class="ok">Einfügen</button><button class="cancel">Abbrechen</button>`;
        wrap.querySelector('.toolbar').after(bar);
        const input = bar.querySelector('input');
        input.focus();
        const apply = () => {
          let url = input.value.trim();
          if (!url) { bar.remove(); return; }
          if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
          ed.focus();
          restoreSel();
          const s = window.getSelection();
          if (s && !s.isCollapsed && ed.contains(s.anchorNode)) {
            document.execCommand('createLink', false, url); // Markierung wird verlinkt
          } else {
            document.execCommand('insertHTML', false, `<a href="${url}" target="_blank">${url}</a>`);
          }
          bar.remove();
          setHtml(ed.innerHTML);
        };
        bar.querySelector('.ok').onclick = apply;
        bar.querySelector('.cancel').onclick = () => bar.remove();
        input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } if (e.key === 'Escape') bar.remove(); };
      } else if (btn.dataset.act === 'image') {
        const file = wrap.querySelector('input[type=file]');
        file.onchange = async () => {
          // Like paste/drop: insert the image into the editor at the saved cursor
          if (file.files[0]) await insertImageFile(file.files[0], (html) => { restoreSel(); document.execCommand('insertHTML', false, html); setHtml(ed.innerHTML); });
          file.value = '';
        };
        file.click();
      } else if (btn.dataset.act === 'shot') {
        if (shotPoll) return; // es läuft schon ein Warten auf einen Screenshot
        btn.disabled = true;
        const insert = (html) => { ed.focus(); restoreSel(); document.execCommand('insertHTML', false, html); setHtml(ed.innerHTML); };
        (async () => {
          if (window.electronBridge?.launchScreenshot) {
            // Desktop: start the native capture tool and wait for a NEW clipboard image.
            const before = await readClipboardShot();
            let launched = false;
            try { launched = !!(await window.electronBridge.launchScreenshot()); } catch {}
            if (launched) {
              await waitForShot((sig) => sig !== (before?.sig || ''), insert, 60000);
            } else if (before) {
              await uploadAndInsertShot(before, insert);
            } else {
              await waitForShot(() => true, insert, 15000);
            }
            return;
          }

          // Browser: capture the screen directly. This avoids relying on an
          // unregistered custom URL scheme and still allows clipboard fallback.
          const captured = await captureScreenImage();
          if (captured) {
            await uploadAndInsertShot(captured, insert);
            return;
          }
          const before = await readClipboardShot();
          if (before) await uploadAndInsertShot(before, insert);
          else await waitForShot(() => true, insert, 15000);
        })().finally(() => { btn.disabled = false; });
      }
      setHtml(ed.innerHTML);
    };
  }

  const applyClipboardImageWidth = () => {
    if (!clipboardImage) return;
    const imgs = [...ed.querySelectorAll('img')];
    const img = imgs[imgs.length - 1];
    if (!img) { clipboardImage = null; return; }
    const apply = () => {
      if (clipboardImage && img.naturalWidth === clipboardImage.naturalWidth &&
          img.naturalHeight === clipboardImage.naturalHeight && clipboardImage.width) {
        img.style.width = clipboardImage.width;
        const px = parseInt(clipboardImage.width, 10);
        if (Number.isFinite(px)) img.setAttribute('width', String(px));
        setHtml(ed.innerHTML);
      }
      clipboardImage = null;
    };
    if (img.complete) apply(); else img.addEventListener('load', apply, { once: true });
  };

  // Insert images (paste & drop)
  ed.addEventListener('paste', async (e) => {
    const items = [...(e.clipboardData?.items || [])].filter((i) => i.type.startsWith('image/'));
    if (!items.length) {
      // Bare URL in the clipboard -> insert it automatically as a link
      const text = (e.clipboardData?.getData('text/plain') || '').trim();
      if (text && /^https?:\/\/\S+$/i.test(text)) {
        e.preventDefault();
        saveSel();
        restoreSel();
        document.execCommand('insertHTML', false, `<a href="${text}" target="_blank">${text}</a>`);
        setHtml(ed.innerHTML);
      }
      return;
    }
    e.preventDefault();
    saveSel();
    for (const item of items) {
      const file = item.getAsFile();
      if (file) await insertImageFile(file, (html) => { restoreSel(); document.execCommand('insertHTML', false, html); setHtml(ed.innerHTML); applyClipboardImageWidth(); });
    }
  });

  // Clicking a link in the editor -> external browser
  ed.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && a.href) {
      e.preventDefault();
      e.stopPropagation();
      api.openExternal(a.href);
    }
  });

  // Native image drag is disabled; file drops still use the dashed target.
  ed.addEventListener('dragover', (e) => {
    e.preventDefault();
    const types = e.dataTransfer ? [...e.dataTransfer.types] : [];
    if (types.includes('Files')) ed.classList.add('drop-active');
  });
  ed.addEventListener('dragleave', () => ed.classList.remove('drop-active'));
  ed.addEventListener('dragstart', (e) => {
    if (e.target.closest && e.target.closest('img')) e.preventDefault();
  });
  ed.addEventListener('drop', async (e) => {
    e.preventDefault();
    ed.classList.remove('drop-active');
    saveSel();
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
    for (const f of files) {
      await insertImageFile(f, (html) => { restoreSel(); document.execCommand('insertHTML', false, html); setHtml(ed.innerHTML); });
    }
  });
}

async function insertImageFile(file, insert) {
  const dataUrl = await new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.readAsDataURL(file);
  });
  const [meta, b64] = dataUrl.split(',');
  const mime = meta.match(/data:(.*?);/)[1];
  const imgUrl = await api.saveImage(mime, b64, file.name);
  const src = (imgUrl.startsWith('/') || imgUrl.startsWith('http') || imgUrl.startsWith('appimg:'))
    ? imgUrl
    : ('appimg:///' + imgUrl);
  insert(`<img src="${src}"><br>`);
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

async function uploadAndInsertShot(img, insert) {
  const url = await api.saveImage(img.mime, img.base64, img.filename || 'screenshot.png');
  const src = (url.startsWith('/') || url.startsWith('http') || url.startsWith('appimg:')) ? url : ('appimg:///' + url);
  insert?.(`<img src="${src}"><br>`);
}

function blobToBase64(blob) {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.readAsDataURL(blob);
  });
}

/* Browser capture: ask the browser for a screen/window stream and take one frame. */
async function captureScreenImage() {
  if (!navigator.mediaDevices?.getDisplayMedia) return null;
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 1 }, audio: false });
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = reject;
    });
    await video.play().catch(() => {});
    // Give the compositor one frame; some browsers expose a black first frame.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 80)));
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    if (!canvas.width || !canvas.height) return null;
    canvas.getContext('2d').drawImage(video, 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return null;
    const base64 = await blobToBase64(blob);
    return {
      mime: 'image/png',
      base64,
      filename: `screenshot-${Date.now()}.png`,
      sig: String(base64.length) + ':' + base64.slice(-32),
    };
  } catch {
    return null;
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
  }
}

/* Waits until an image matching accepted(sig) is in the clipboard, then inserts it */
function waitForShot(accepted, insert, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    const id = setInterval(async () => {
      const img = await readClipboardShot();
      if (img && accepted(img.sig || '')) {
        clearInterval(id); if (shotPoll === id) shotPoll = null;
        try { await uploadAndInsertShot(img, insert); } catch (err) { console.error('[screenshot]', err); }
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(id); if (shotPoll === id) shotPoll = null;
        resolve();
      }
    }, 500);
    shotPoll = id;
  });
}

export { buildEditor };
