'use strict';

/**
 * App startup: theme/i18n, auth gates, session and live data sync.
 */

import { handleOverlayModalEscape, handleOverlayStackEscape } from '../core/overlay-stack.js';

/** Starts the app against the given context. */
export async function initApp(__ctx) {
  __ctx.$('#new-task-btn')?.addEventListener('click', () => __ctx.newTask());
  // Windows: title bar hidden -> add a real drag strip at the top edge
  if (/Windows/.test(navigator.userAgent)) {
    document.body.classList.add('win');
    const strip = document.createElement('div');
    strip.id = 'drag-strip';
    document.body.appendChild(strip);
  }

  __ctx.i18n.onChange(() => { __ctx.applyStaticI18n(); __ctx.renderAccountBar(); __ctx.render(); });
  __ctx.applyTheme(localStorage.getItem('theme') || 'light', { sync: false });
  __ctx.applyFontSize(localStorage.getItem('font_size') || 'normal', { sync: false });
  __ctx.applyStaticI18n();
  __ctx.loadVersionLine();
  __ctx.$('#theme-btn').onclick = () => __ctx.applyTheme(document.body.classList.contains('dark') ? 'light' : 'dark');

  document.addEventListener('keydown', __ctx.handleShortcutKeydown);

  // Esc closes only the topmost linked overlay before the normal overlay staircase.
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    if (e.key !== 'Escape') return;
    if (handleOverlayModalEscape(e)) return;
    if (__ctx.palette.isOpen()) { consumeEscape(e); __ctx.palette.close(); return; }
    if (__ctx.shortcutHelp.isOpen()) { consumeEscape(e); __ctx.shortcutHelp.close(); return; }
    if (handleOverlayStackEscape(e)) return;
    const ov = __ctx.getOverlay();
    if (ov) {
      consumeEscape(e);
      if (ov.sub) { __ctx.setOverlay({ ...ov, sub: null }); __ctx.renderOverlay(); } else __ctx.closeOverlay();
    } else if (__ctx.projectOverlay.isOpen()) {
      if (__ctx.projectOverlay.restoreMaximizedCard?.()) { consumeEscape(e); return; }
      consumeEscape(e);
      __ctx.projectOverlay.close();
    } else if (__ctx.filterPanelOpen) {
      consumeEscape(e);
      __ctx.filterPanelOpen = false;
      const pop = document.querySelector('#filter-pop');
      const btn = document.querySelector('#filter-btn');
      if (pop) pop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  });

  // Clicking outside closes the filter popover and the "More" sort menu
  document.addEventListener('click', (e) => {
    if (!document.contains(e.target)) return; // Klick aus bereits neu gerendertem DOM
    const filterWrap = document.querySelector('.filter-wrap');
    if (__ctx.filterPanelOpen && filterWrap && !filterWrap.contains(e.target)) {
      __ctx.filterPanelOpen = false;
      const pop = document.querySelector('#filter-pop');
      const btn = document.querySelector('#filter-btn');
      if (pop) pop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    for (const menu of document.querySelectorAll('.pill-menu')) {
      if (menu.hidden) continue;
      const wrap = menu.parentElement;
      if (wrap && !wrap.contains(e.target)) {
        menu.hidden = true;
        wrap.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', 'false');
      }
    }
  });

  // Check session / login
  const sess = await __ctx.api.getSession();
  if (sess.authenticated) {
    __ctx.currentUser = sess.user;
    __ctx.applyUserPreferences(__ctx.currentUser);
    if (__ctx.currentUser.must_change_password) {
      __ctx.render();
      __ctx.currentUser = await __ctx.showPasswordChangeGate(__ctx.currentUser);
    }
  } else {
    __ctx.render();
    await __ctx.showAuthGate(!!sess.needsSetup);
  }

  __ctx.renderAccountBar();
  await __ctx.loadAllData();
  __ctx.api.connectEvents();

  let authPromptOpen = false;
  window.addEventListener('mytodos:auth-required', async () => {
    if (authPromptOpen) return;
    authPromptOpen = true;
    __ctx.api.disconnectEvents();
    __ctx.currentUser = null;
    __ctx.renderAccountBar();
    await __ctx.showAuthGate(false);
    authPromptOpen = false;
    __ctx.renderAccountBar();
    await __ctx.loadAllData();
    __ctx.api.connectEvents();
    __ctx.render();
  });

  // Apply external changes (MCP server, another browser window) live
  __ctx.api.onDataChanged(async () => {
    await __ctx.loadAllData();
    __ctx.render();
  });

  __ctx.render();
}

function consumeEscape(event) {
  event.preventDefault();
  event.stopPropagation();
}
