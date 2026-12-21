'use strict';

/**
 * Rich editor module: lists
 */

export function installLists(__ctx) {
  
  
    /* ---------- List nesting and exit ---------- */
    function listItemForSelection() {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !__ctx.selValid(sel.getRangeAt(0))) return null;
      let node = sel.anchorNode;
      if (!node || !__ctx.ed.contains(node)) return null;
      if (node.nodeType === 3) node = node.parentElement;
      const li = node && node.closest ? node.closest('li') : null;
      if (!li || !__ctx.ed.contains(li)) return null;
      const list = li.parentElement;
      if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) return null;
      return li;
    }
  
  
    function isEmptyListItem(li) {
      return !!li && !li.textContent.trim() && !li.querySelector('img, hr, ul, ol');
    }
  
  
    function indentListItem(li) {
      const prev = li.previousElementSibling;
      if (!prev || prev.tagName !== 'LI') return false;
      const list = li.parentElement;
      if (!list) return false;
      let nested = [...prev.children].reverse().find((ch) => ch.tagName === 'UL' || ch.tagName === 'OL');
      if (!nested) {
        nested = document.createElement(list.tagName);
        if (list.className) nested.className = list.className;
        prev.appendChild(nested);
      }
      nested.appendChild(li);
      return true;
    }
  
  
    function outdentListItem(li) {
      const list = li.parentElement;
      if (!list) return false;
      const parentLi = list.parentElement;
      if (!parentLi || parentLi.tagName !== 'LI') return false;
      const outerList = parentLi.parentElement;
      if (!outerList) return false;
      outerList.insertBefore(li, parentLi.nextSibling);
      if (!list.children.length) list.remove();
      return true;
    }
  
  
    function exitEmptyListItem(li) {
      const list = li.parentElement;
      if (!list) return null;
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      const prev = li.previousElementSibling;
      const next = li.nextElementSibling;
      if (!prev && !next) {
        list.replaceWith(p);
      } else if (!prev) {
        li.remove();
        list.before(p);
      } else if (!next) {
        li.remove();
        list.after(p);
      } else {
        const newList = list.cloneNode(false);
        let n = next;
        while (n) {
          const nextN = n.nextElementSibling;
          if (n.tagName === 'LI') newList.appendChild(n);
          n = nextN;
        }
        li.remove();
        list.after(p, newList);
      }
      __ctx.placeCaret(p, true);
      return p;
    }
  
  
    function listItemToParagraph(li) {
      const list = li.parentElement;
      if (!list) return null;
      const prev = li.previousElementSibling;
      const next = li.nextElementSibling;
      const p = document.createElement('p');
      const nestedLists = [];
      // Move content into a paragraph, but promote nested lists out of it
      // (a <ul> inside <p> is invalid and renders as an extra blank line).
      for (const child of [...li.childNodes]) {
        if (child.nodeType === 1 && (child.tagName === 'UL' || child.tagName === 'OL')) {
          nestedLists.push(child);
        } else {
          p.appendChild(child);
        }
      }
      __ctx.cleanChecklistLi(p);
      if (!p.textContent.trim() && !p.querySelector('img, br, hr')) p.innerHTML = '<br>';
      if (!prev && !next) {
        list.replaceWith(p, ...nestedLists);
      } else if (!prev) {
        li.remove();
        list.before(p, ...nestedLists);
      } else if (!next) {
        li.remove();
        list.after(p, ...nestedLists);
      } else {
        const newList = list.cloneNode(false);
        let n = next;
        while (n) {
          const nextN = n.nextElementSibling;
          if (n.tagName === 'LI') newList.appendChild(n);
          n = nextN;
        }
        li.remove();
        list.after(p, ...nestedLists, newList);
      }
      return p;
    }
  
  
    function handleListIndent(li, outdent) {
      const offsets = __ctx.captureSelectionOffsets(li);
      __ctx.ensureHistoryBase();
      let root = li;
      let changed = false;
      if (outdent) {
        changed = __ctx.outdentListItem(li);
        if (!changed) {
          const p = __ctx.listItemToParagraph(li);
          if (p) { changed = true; root = p; }
        }
      } else {
        changed = __ctx.indentListItem(li);
      }
      if (!changed) return;
      __ctx.setHtml(__ctx.currentHtml());
      if (offsets) __ctx.setSelectionOffsets(offsets, root);
      else __ctx.saveSel();
      __ctx.commitHistory();
      __ctx.updateBlockLabel();
    }
  
  
    function handleCodeTab(pre, outdent) {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !__ctx.selValid(sel.getRangeAt(0))) return;
      if (!outdent) {
        __ctx.ensureHistoryBase();
        document.execCommand('insertText', false, '  ');
        __ctx.setHtml(__ctx.currentHtml());
        __ctx.commitHistory();
        return;
      }
      const r = sel.getRangeAt(0);
      if (!r.collapsed || r.startContainer.nodeType !== 3) return;
      const node = r.startContainer;
      const text = node.textContent;
      const lineStart = text.lastIndexOf('\n', r.startOffset - 1) + 1;
      const match = /^ {1,2}/.exec(text.slice(lineStart));
      if (!match) return;
      __ctx.ensureHistoryBase();
      const newText = text.slice(0, lineStart) + text.slice(lineStart + match[0].length);
      const newOffset = Math.max(lineStart, r.startOffset - match[0].length);
      node.textContent = newText;
      const nr = document.createRange();
      nr.setStart(node, newOffset);
      nr.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nr);
      __ctx.setHtml(__ctx.currentHtml());
      __ctx.commitHistory();
    }

  return { listItemForSelection, isEmptyListItem, indentListItem, outdentListItem, exitEmptyListItem, listItemToParagraph, handleListIndent, handleCodeTab };
}
