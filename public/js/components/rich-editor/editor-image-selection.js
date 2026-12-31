'use strict';

/** Installs image selection and resize overlay state. */
export function initializeEditorImageSelection(__ctx) {
    // Image size: click an image -> selection frame + handle in the bottom right, drag dynamically;
    // Frame/handle are floating overlays (they do not pollute the note HTML); width (px) stays in the HTML.
    // Pixel width keeps the image stable when the editor changes width (notes maximize/minimize).
    __ctx.imgHandle = null;
  __ctx.imgFrame = null;
  __ctx.imgCur = null;
  __ctx.imgDrag = null;
  __ctx.imgLayer = null;


    __ctx.moveCandidate = null;
  __ctx.moveGhost = null;

   // custom image move (no native image drag)
    __ctx.clipboardImage = null;

   // width/dimensions of the image copied with Ctrl+C/X
    __ctx.hideImgHandle = () => {
      if (__ctx.imgLayer) { __ctx.imgLayer.remove(); __ctx.imgLayer = null; }
      __ctx.imgHandle = null;
      __ctx.imgFrame = null;
      __ctx.imgCur = null;
    };


    __ctx.positionImgHandle = () => {
      if (!__ctx.imgHandle || !__ctx.imgLayer || !__ctx.imgCur || !__ctx.imgCur.isConnected) return;
      // The layer covers only the visible editor viewport. Clipping the frame and
      // handle here keeps them inside the input area even for oversized images.
      const er = __ctx.ed.getBoundingClientRect(), wr = __ctx.wrap.getBoundingClientRect();
      __ctx.imgLayer.style.left = (er.left - wr.left) + 'px';
      __ctx.imgLayer.style.top = (er.top - wr.top) + 'px';
      __ctx.imgLayer.style.width = er.width + 'px';
      __ctx.imgLayer.style.height = er.height + 'px';
      const lr = __ctx.imgLayer.getBoundingClientRect(), ir = __ctx.imgCur.getBoundingClientRect();
      // Keep the handle fully inside the visible editor area (the layer clips
      // the frame, but the handle must stay reachable).
      const hs = 14;
      const hx = Math.max(0, Math.min(er.width - hs, ir.right - lr.left - hs - 2));
      const hy = Math.max(0, Math.min(er.height - hs, ir.bottom - lr.top - hs - 2));
      __ctx.imgHandle.style.left = hx + 'px';
      __ctx.imgHandle.style.top = hy + 'px';
      __ctx.imgFrame.style.left = (ir.left - lr.left - 3) + 'px';
      __ctx.imgFrame.style.top = (ir.top - lr.top - 3) + 'px';
      __ctx.imgFrame.style.width = (ir.width + 4) + 'px';
      __ctx.imgFrame.style.height = (ir.height + 4) + 'px';
    };


    __ctx.selectImg = (img) => {
      if (__ctx.readOnly) {
        __ctx.hideImgHandle();
        return;
      }
      if (getComputedStyle(__ctx.wrap).position === 'static') __ctx.wrap.style.position = 'relative';
      __ctx.imgCur = img;
      if (!__ctx.imgHandle) {
        __ctx.imgLayer = document.createElement('div');
        __ctx.imgLayer.className = 'img-frame-layer';
        __ctx.wrap.appendChild(__ctx.imgLayer);
        __ctx.imgFrame = document.createElement('div');
        __ctx.imgFrame.className = 'img-frame';
        __ctx.imgLayer.appendChild(__ctx.imgFrame);
        __ctx.imgHandle = document.createElement('div');
        __ctx.imgHandle.className = 'img-handle';
        __ctx.imgHandle.title = __ctx.tr('Ziehen zum Ändern der Bildgröße');
        __ctx.imgHandle.addEventListener('mousedown', (e) => {
          if (__ctx.readOnly) return;
          e.preventDefault();
          e.stopPropagation();
          if (!__ctx.imgCur || !__ctx.imgCur.isConnected) return;
          __ctx.ensureHistoryBase();
          const ir = __ctx.imgCur.getBoundingClientRect();
          __ctx.imgDrag = { startX: e.clientX, startW: ir.width, maxW: __ctx.ed.getBoundingClientRect().width };
          document.body.style.cursor = 'nwse-resize';
        });
        __ctx.imgLayer.appendChild(__ctx.imgHandle);
      }
      __ctx.positionImgHandle();
    };
}
