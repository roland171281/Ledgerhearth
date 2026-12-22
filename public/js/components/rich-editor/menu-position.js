'use strict';

/** Viewport positioning and top-layer popover helpers for editor menus. */

/**
 * Shows the menu in the browser top layer so ancestor overflow/containment
 * cannot clip it. Falls back to normal fixed positioning if unsupported.
 */
export function openMenuPopover(menuEl) {
  if (!menuEl || typeof menuEl.showPopover !== 'function') return;
  try {
    if (!menuEl.matches(':popover-open')) menuEl.showPopover();
  } catch {
    try { menuEl.showPopover(); } catch {}
  }
}

/** Hides the menu popover again if it is currently open. */
export function closeMenuPopover(menuEl) {
  if (!menuEl || typeof menuEl.hidePopover !== 'function') return;
  try {
    if (menuEl.matches(':popover-open')) menuEl.hidePopover();
  } catch {
    try { menuEl.hidePopover(); } catch {}
  }
}

/**
 * Places the fixed/overlay menu near the anchor, flips above if needed and
 * limits its height to the available viewport space so long menus scroll.
 * A preferred height keeps tall pickers below the anchor when usable space remains.
 */
export function positionMenuElement(menuEl, anchorRect, { preferredBelowHeight = Infinity } = {}) {
  if (!menuEl || !anchorRect) return;
  const margin = 8;
  const gap = 6;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const scrollTop = menuEl.scrollTop;
  menuEl.style.maxHeight = '';
  menuEl.style.left = '0px';
  menuEl.style.top = '0px';
  const width = Math.min(menuEl.offsetWidth || 244, Math.max(120, vw - margin * 2));
  const naturalHeight = Math.max(menuEl.scrollHeight || 0, menuEl.offsetHeight || 0) || 200;
  const maxViewportHeight = Math.max(0, vh - margin * 2);
  const idealHeight = Math.min(naturalHeight, maxViewportHeight);
  const below = Math.max(0, vh - anchorRect.bottom - gap - margin);
  const above = Math.max(0, anchorRect.top - gap - margin);
  const placeBelow = below >= Math.min(idealHeight, preferredBelowHeight) || below >= above;
  const space = (placeBelow ? below : above) || maxViewportHeight;
  const height = Math.max(1, Math.min(idealHeight || 200, space));
  menuEl.style.maxHeight = Math.round(height) + 'px';
  const left = Math.max(margin, Math.min(anchorRect.left, vw - width - margin));
  let top = placeBelow ? anchorRect.bottom + gap : anchorRect.top - gap - height;
  top = Math.max(margin, Math.min(top, Math.max(margin, vh - height - margin)));
  menuEl.style.left = Math.round(left) + 'px';
  menuEl.style.top = Math.round(top) + 'px';
  menuEl.scrollTop = Math.min(scrollTop, menuEl.scrollHeight);
}
