'use strict';

/** Owns project overlay open/close state and description persistence. */
export function installProjectOverlaySession(__ctx) {
    function plainText(html) {
      const node = document.createElement('div');
      node.innerHTML = String(html || '').replace(/<\/(p|div|li|h[1-6]|ul|ol)>/gi, '$& ');
      return (node.textContent || '').replace(/\s+/g, ' ').trim();
    }

    async function refresh() {
      await __ctx.loadAllData();
      __ctx.render();
    }

    function flushDescription() {
      if (__ctx.descTimer) { clearTimeout(__ctx.descTimer); __ctx.descTimer = null; }
      if (__ctx.pendingDesc === null) return Promise.resolve();
      const { id, html } = __ctx.pendingDesc;
      __ctx.pendingDesc = null;
      return __ctx.api.patchProject(id, { description: html })
        .catch((e) => console.error('[patchProject description]', e));
    }

    function scheduleDescription(id, html) {
      __ctx.pendingDesc = { id, html };
      if (__ctx.descTimer) clearTimeout(__ctx.descTimer);
      __ctx.descTimer = setTimeout(() => {
        __ctx.descTimer = null;
        const pending = __ctx.pendingDesc;
        __ctx.pendingDesc = null;
        if (pending) {
          __ctx.api.patchProject(pending.id, { description: pending.html })
            .catch((e) => console.error('[patchProject description]', e));
        }
      }, 600);
    }

    function open(id) {
      if (__ctx.openId && __ctx.openId !== id) { __ctx.flushDescription(); __ctx.dom?.flushPages?.(); }
      __ctx.openId = id;
      __ctx.render();
    }

    function close() {
      __ctx.flushDescription();
      __ctx.dom?.flushPages?.();
      __ctx.openId = null;
      document.body.classList.remove('project-overlay-open');
      __ctx.render();
    }

    function isOpen() { return !!__ctx.openId; }

    function getOpenId() { return __ctx.openId; }

  return { plainText, refresh, flushDescription, scheduleDescription, open, close, isOpen, getOpenId };
}
