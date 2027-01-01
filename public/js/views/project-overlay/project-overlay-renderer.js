'use strict';

/**
 * Creates and removes the visible project overlay for the active project.
 */

export function installProjectOverlayRenderer(__ctx) {
      function disposeOverlay() {
        if (!__ctx.dom) return;
        __ctx.dom.disposeMenu?.();
        __ctx.dom.disposeSearch?.();
        __ctx.dom.disposePages?.();
        __ctx.dom.disposeDescription?.();
        __ctx.dom.root.remove();
        __ctx.dom = null;
      }
  
  
    function renderProjectOverlay() {
      if (!__ctx.openId) {
        document.body.classList.remove('project-overlay-open');
        disposeOverlay();
        return;
      }
      const project = __ctx.projectById(__ctx.openId);
      if (!project) {
        document.body.classList.remove('project-overlay-open');
        disposeOverlay();
        __ctx.openId = null;
        return;
      }
      document.body.classList.add('project-overlay-open');
      // Same window already open? -> just synchronize (no flicker, editor keeps focus)
      if (__ctx.dom && __ctx.dom.builtFor === project.id && document.contains(__ctx.dom.root)) {
        __ctx.sync(project);
        return;
      }
      disposeOverlay();
      __ctx.dom = __ctx.build(project);
      __ctx.sync(project);
    }

  return { renderProjectOverlay };
}
