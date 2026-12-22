'use strict';

/**
 * Rich editor module: menu-bubble
 */

import { positionMenuElement, openMenuPopover, closeMenuPopover } from './menu-position.js';

/** Installs toolbar/slash menu rendering, execution and positioning. */
export function installMenuBubble(__ctx) {
  
    function buildMenuData(mode, query) {
      const q = (query || '').trim().toLowerCase();
      const groups = [];
      const items = [];
      for (const g of __ctx.MENUS[mode] || []) {
        const matched = g.ids.map((id) => __ctx.CMD[id]).filter((c) => {
          if (c.id === 'link-internal' && !__ctx.linkContext()) return false;
          if (!q) return true;
          return c.label.toLowerCase().includes(q) || c.id.toLowerCase().includes(q) ||
            (c.aliases || []).some((a) => a.includes(q));
        });
        if (matched.length) {
          groups.push({ title: g.title, items: matched });
          items.push(...matched);
        }
      }
      return { groups, items };
    }
  
  
    function renderMenu() {
      if (!__ctx.menuState) return;
      const st = __ctx.menuState;
      __ctx.menuEl.innerHTML = '';
      if (!st.items.length) {
        const empty = document.createElement('div');
        empty.className = 'menu-empty';
        empty.textContent = __ctx.tr('Kein Befehl gefunden');
        __ctx.menuEl.appendChild(empty);
        return;
      }
      let first = true;
      for (const g of st.groups) {
        if (!first) {
          const sep = document.createElement('div');
          sep.className = 'menu-sep';
          __ctx.menuEl.appendChild(sep);
        }
        first = false;
        if (g.title) {
          const gt = document.createElement('div');
          gt.className = 'menu-group';
          gt.textContent = g.title;
          __ctx.menuEl.appendChild(gt);
        }
        for (const cmd of g.items) {
          const idx = st.items.indexOf(cmd);
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'menu-item' + (idx === st.active ? ' active' : '');
          row.dataset.cmd = cmd.id;
          row.setAttribute('role', 'menuitem');
          const ico = document.createElement('span');
          ico.className = 'mi-ico';
          ico.textContent = cmd.ico || '';
          const label = document.createElement('span');
          label.className = 'mi-label';
          label.textContent = cmd.label;
          row.append(ico, label);
          if (cmd.hint && cmd.id !== 'quote') {
            const hint = document.createElement('span');
            hint.className = 'mi-hint';
            hint.textContent = cmd.hint;
            row.appendChild(hint);
          }
          __ctx.menuEl.appendChild(row);
        }
      }
      const active = __ctx.menuEl.querySelector('.menu-item.active');
      if (active) {
        const ar = active.getBoundingClientRect();
        const mr = __ctx.menuEl.getBoundingClientRect();
        if (ar.top < mr.top) __ctx.menuEl.scrollTop -= (mr.top - ar.top);
        else if (ar.bottom > mr.bottom) __ctx.menuEl.scrollTop += (ar.bottom - mr.bottom);
      }
    }
  
  
    function positionMenu(anchorRect) {
      positionMenuElement(__ctx.menuEl, anchorRect);
    }
  
  
    function openMenu(mode, anchorRect, query = '') {
      const data = __ctx.buildMenuData(mode, query);
      __ctx.menuState = { mode, query: query || '', groups: data.groups, items: data.items, active: 0, anchor: anchorRect };
      __ctx.menuEl.hidden = false;
      __ctx.renderMenu();
      openMenuPopover(__ctx.menuEl);
      __ctx.positionMenu(anchorRect);
    }
  
  
    function closeMenu() {
      __ctx.hideTablePicker();
      if (!__ctx.menuState && __ctx.menuEl.hidden) return;
      closeMenuPopover(__ctx.menuEl);
      __ctx.menuState = null;
      __ctx.menuEl.hidden = true;
      __ctx.menuEl.style.maxHeight = '';
      for (const btn of __ctx.toolbarEl.querySelectorAll('.tb-btn[data-menu]')) {
        btn.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
      }
      __ctx.updateBubble();
    }
  
  
    function rebuildSlashMenu(q, anchorRect) {
      if (!__ctx.menuState) return;
      const data = __ctx.buildMenuData('slash', q);
      const prevActive = __ctx.menuState.items[__ctx.menuState.active];
      const keepIdx = prevActive ? data.items.indexOf(prevActive) : -1;
      __ctx.menuState.query = q;
      __ctx.menuState.groups = data.groups;
      __ctx.menuState.items = data.items;
      __ctx.menuState.active = keepIdx >= 0 ? keepIdx : 0;
      __ctx.menuState.anchor = anchorRect;
      __ctx.renderMenu();
      __ctx.positionMenu(anchorRect);
    }
  
  
    function executeMenu(cmd) {
      if (!cmd) return;
      const { mode, anchor } = __ctx.menuState || {};
      __ctx.closeMenu();
      if (mode === 'slash') {
        __ctx.clearSlash(__ctx.currentBlock());
      }
      __ctx.applyBlock(cmd.id, anchor);
    }
  
  
  
    /* ---------- Slash trigger ---------- */
    function updateSlash() {
      if (__ctx.readOnly) return;
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !sel.isCollapsed || !__ctx.selValid(sel.getRangeAt(0))) {
        if (__ctx.menuState && __ctx.menuState.mode === 'slash') __ctx.closeMenu();
        return;
      }
      const r = sel.getRangeAt(0);
      if (r.startContainer.nodeType !== 3) {
        if (__ctx.menuState && __ctx.menuState.mode === 'slash') __ctx.closeMenu();
        return;
      }
      const parentEl = r.startContainer.parentElement;
      if (!parentEl) { if (__ctx.menuState && __ctx.menuState.mode === 'slash') __ctx.closeMenu(); return; }
      if (parentEl.closest && (parentEl.closest('pre') || parentEl.closest('li'))) {
        if (__ctx.menuState && __ctx.menuState.mode === 'slash') __ctx.closeMenu();
        return;
      }
      let block = parentEl.closest ? parentEl.closest('p, h1, h2, h3, h4, h5, h6, blockquote, div') : null;
      if (block === __ctx.ed) block = null;
      const direct = parentEl === __ctx.ed;
      if (!block && !direct) {
        if (__ctx.menuState && __ctx.menuState.mode === 'slash') __ctx.closeMenu();
        return;
      }
      const container = block || __ctx.ed;
      const before = r.startContainer.textContent.slice(0, r.startOffset);
      const after = r.startContainer.textContent.slice(r.startOffset);
      const isSlash = !after && before.startsWith('/') && container.textContent.trim() === before;
      if (isSlash) {
        const q = before.slice(1);
        const rangeRect = r.getBoundingClientRect();
        let anchor = rangeRect;
        if (!rangeRect || (rangeRect.width === 0 && rangeRect.height === 0 && rangeRect.top === 0 && rangeRect.left === 0)) {
          const base = (block || __ctx.ed).getBoundingClientRect();
          anchor = { left: base.left + 8, top: base.top + 8, right: base.left + 8, bottom: base.top + 28, width: 0, height: 20 };
        }
        if (__ctx.menuState && __ctx.menuState.mode === 'slash') __ctx.rebuildSlashMenu(q, anchor);
        else {
          if (__ctx.menuState) __ctx.closeMenu();
          __ctx.openMenu('slash', anchor, q);
        }
      } else if (__ctx.menuState && __ctx.menuState.mode === 'slash') {
        __ctx.closeMenu();
      }
    }
  
  
  
    /* ---------- Bubble menu ---------- */
    function repositionMenu() {
      if (!__ctx.menuState || __ctx.menuEl.hidden) return;
      if (__ctx.menuState.mode === 'slash') {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount || !__ctx.selValid(sel.getRangeAt(0))) {
          __ctx.closeMenu();
          return;
        }
        const anchor = sel.getRangeAt(0).getBoundingClientRect();
        __ctx.menuState.anchor = anchor;
        __ctx.positionMenu(anchor);
        return;
      }
      const btn = __ctx.toolbarEl.querySelector('.tb-btn[data-menu].open');
      if (btn) __ctx.positionMenu(btn.getBoundingClientRect());
    }
    
    
    function updateBubble() {
      if (__ctx.readOnly || __ctx.menuState) { __ctx.bubbleEl.hidden = true; return; }
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || sel.isCollapsed || !__ctx.selValid(sel.getRangeAt(0)) || !__ctx.ed.contains(sel.focusNode)) {
        __ctx.bubbleEl.hidden = true;
        return;
      }
      const r = sel.getRangeAt(0);
      if (r.toString().trim() === '') { __ctx.bubbleEl.hidden = true; return; }
      __ctx.ensurePositioned();
      __ctx.bubbleEl.hidden = false;
      const wr = __ctx.wrap.getBoundingClientRect();
      const rect = r.getBoundingClientRect();
      const bw = __ctx.bubbleEl.offsetWidth || 250;
      const bh = __ctx.bubbleEl.offsetHeight || 36;
      const toolbarBottom = __ctx.toolbarEl.getBoundingClientRect().bottom - wr.top;
      let left = rect.left - wr.left + rect.width / 2 - bw / 2;
      let top = rect.top - wr.top - bh - 9;
      if (top < toolbarBottom + 8) top = rect.bottom - wr.top + 9;
      left = Math.max(8, Math.min(wr.width - bw - 8, left));
      __ctx.bubbleEl.style.left = left + 'px';
      __ctx.bubbleEl.style.top = Math.max(8, top) + 'px';
      const node = sel.anchorNode && sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
      for (const btn of __ctx.bubbleEl.querySelectorAll('button[data-cmd]')) {
        const cmd = btn.dataset.cmd;
        let active = false;
        try {
          if (cmd === 'bold' || cmd === 'italic' || cmd === 'underline' || cmd === 'strikeThrough') {
            active = document.queryCommandState(cmd);
          } else if (cmd === 'code') {
            active = !!(node && node.closest && node.closest('code'));
          } else if (cmd === 'link') {
            active = !!(node && node.closest && node.closest('a'));
          } else if (cmd === 'superscript') {
            active = !!(node && node.closest && node.closest('sup'));
          } else if (cmd === 'subscript') {
            active = !!(node && node.closest && node.closest('sub'));
          }
        } catch {}
        btn.classList.toggle('active', active);
      }
    }
  
  
    function wrapSelection(tag, attrs) {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || sel.isCollapsed) return;
      const r = sel.getRangeAt(0);
      const el = document.createElement(tag);
      if (attrs) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      el.appendChild(r.extractContents());
      r.insertNode(el);
      r.setStartAfter(el);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    }
  
  
    function updateBlockLabel() {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !__ctx.selValid(sel.getRangeAt(0))) return;
      const block = __ctx.currentBlock();
      let cat = 'text';
      if (block) {
        if (block.tagName === 'LI') cat = 'list';
        else if (block.tagName === 'PRE' || block.tagName === 'BLOCKQUOTE') cat = 'codeblock';
      }
      for (const btn of __ctx.toolbarEl.querySelectorAll('.tb-btn[data-menu]')) {
        btn.classList.toggle('current', btn.dataset.menu === cat);
      }
    }

  return { buildMenuData, renderMenu, positionMenu, openMenu, closeMenu, rebuildSlashMenu, executeMenu, updateSlash, repositionMenu, updateBubble, wrapSelection, updateBlockLabel };
}
