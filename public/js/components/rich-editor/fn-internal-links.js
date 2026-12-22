'use strict';

/** Editor actions for applying, removing and opening structured internal links. */

import { anchorForRange, parseInternalLink, setInternalLinkAttributes } from './internal-links.js';

/** Installs internal-link actions on the shared rich-editor context. */
export function installInternalLinks(__ctx) {
  function linkContext() {
    if (__ctx.readOnly || typeof __ctx.getLinkContext !== 'function') return null;
    const context = __ctx.getLinkContext();
    if (!context || !context.sourceType || !context.sourceId) return null;
    return context;
  }

  function currentAnchor() {
    const sel = window.getSelection();
    if (sel?.rangeCount) {
      const anchor = anchorForRange(sel.getRangeAt(0), __ctx.ed);
      if (anchor) return anchor;
    }
    return anchorForRange(__ctx.savedRange, __ctx.ed);
  }

  function finishEdit() {
    __ctx.setHtml(__ctx.currentHtml());
    __ctx.commitHistory();
    __ctx.updateBubble();
    __ctx.updateBlockLabel();
    __ctx.saveSel();
  }

  function applyInternalTarget(target) {
    if (!linkContext() || !target?.id) return false;
    __ctx.ed.focus({ preventScroll: true });
    __ctx.restoreSel(true);
    const sel = window.getSelection();
    if (!sel?.rangeCount) return false;
    const range = sel.getRangeAt(0);
    if (!__ctx.selValid(range)) return false;
    __ctx.ensureHistoryBase();
    let anchor = anchorForRange(range, __ctx.ed);

    if (anchor) {
      setInternalLinkAttributes(anchor, target);
    } else if (!range.collapsed) {
      const temporary = document.createElement('a');
      setInternalLinkAttributes(temporary, target);
      document.execCommand('createLink', false, temporary.getAttribute('href'));
      const after = window.getSelection();
      const changedRange = after?.rangeCount ? after.getRangeAt(0) : range;
      const candidates = [...__ctx.ed.querySelectorAll('a')].filter((item) => {
        try { return changedRange.intersectsNode(item); } catch { return false; }
      });
      anchor = candidates[candidates.length - 1] || anchorForRange(changedRange, __ctx.ed);
      if (anchor) setInternalLinkAttributes(anchor, target);
    } else {
      anchor = document.createElement('a');
      setInternalLinkAttributes(anchor, target);
      anchor.textContent = String(target.title || target.id);
      range.insertNode(anchor);
      const after = document.createRange();
      after.setStartAfter(anchor);
      after.collapse(true);
      sel.removeAllRanges();
      sel.addRange(after);
    }

    if (!anchor) return false;
    finishEdit();
    return true;
  }

  function removeLink(anchor = currentAnchor()) {
    if (!anchor || !__ctx.ed.contains(anchor) || __ctx.readOnly) return false;
    __ctx.ensureHistoryBase();
    const parent = anchor.parentNode;
    while (anchor.firstChild) parent.insertBefore(anchor.firstChild, anchor);
    anchor.remove();
    if (parent) __ctx.placeCaretAtEnd(parent);
    finishEdit();
    return true;
  }

  function openInternalLink(anchor, event) {
    const target = parseInternalLink(anchor);
    if (!target) return false;
    event?.preventDefault();
    event?.stopPropagation();
    if (typeof __ctx.onInternalLink === 'function') __ctx.onInternalLink(target, anchor);
    else {
      __ctx.wrap.dispatchEvent(new CustomEvent('mytodos:internal-link', {
        bubbles: true,
        detail: target,
      }));
    }
    return true;
  }

  return { linkContext, currentAnchor, applyInternalTarget, removeLink, openInternalLink };
}
