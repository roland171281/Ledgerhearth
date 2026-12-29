'use strict';

/**
 * Creates and removes the visible project overlay for the active project.
 */

export function installProjectOverlayRenderer(__ctx) {
  
  
    function renderProjectOverlay() {
      if (!__ctx.openId) {
        document.body.classList.remove('project-overlay-open');
        if (__ctx.dom) { __ctx.dom.root.remove(); __ctx.dom = null; }
        return;
      }
      const project = __ctx.projectById(__ctx.openId);
      if (!project) {
        document.body.classList.remove('project-overlay-open');
        if (__ctx.dom) { __ctx.dom.root.remove(); __ctx.dom = null; }
        __ctx.openId = null;
        return;
      }
      document.body.classList.add('project-overlay-open');
      // Same window already open? -> just synchronize (no flicker, editor keeps focus)
      if (__ctx.dom && __ctx.dom.builtFor === project.id && document.contains(__ctx.dom.root)) {
        __ctx.sync(project);
        return;
      }
      if (__ctx.dom) __ctx.dom.root.remove();
      __ctx.dom = __ctx.build(project);
      __ctx.sync(project);
    }

  return { renderProjectOverlay };
}
