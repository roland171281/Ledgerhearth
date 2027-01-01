'use strict';

import { tr } from '../core/format.js';

export function createTagEditor({ allTagCounts, patchTaskRemote }) {
function buildTagEditor(wrap, t) {
  const renderChips = () => {
    wrap.innerHTML = '';
    // Single line: chips + input in a scrollable row, dropdown outside (so it is not clipped)
    const box = document.createElement('div');
    box.className = 'tag-chips';
    for (const g of t.tags || []) {
      const chip = document.createElement('span');
      chip.className = 'tag-chip';
      chip.textContent = g;
      const x = document.createElement('button');
      x.className = 'chip-x';
      x.textContent = '✕';
      x.title = tr('Tag entfernen');
      x.onclick = (e) => {
        e.stopPropagation();
        t.tags = (t.tags || []).filter((z) => z !== g);
        if (!t.tags.length) delete t.tags;
        patchTaskRemote(t.id, { tags: t.tags || [] });
        renderChips();
      };
      chip.appendChild(x);
      box.appendChild(chip);
    }
    const input = document.createElement('input');
    input.className = 'tag-input';
    input.placeholder = (t.tags || []).length ? '' : 'tag1, tag2';
    box.appendChild(input);
    wrap.appendChild(box);
    const toEnd = () => { box.scrollLeft = box.scrollWidth; };

    // Dropdown with suggestions (outside the scroll box)
    const dd = document.createElement('div');
    dd.className = 'tag-dd';
    dd.style.display = 'none';
    wrap.appendChild(dd);
    let open = false, items = [], sel = -1;
    const closeDD = () => { open = false; dd.style.display = 'none'; };
    const paint = () => {
      [...dd.children].forEach((el, i) => el.classList.toggle('sel', i === sel));
    };
    const openDD = () => {
      const q = input.value.trim();
      const ql = q.toLowerCase();
      items = allTagCounts().filter((c) =>
        !(t.tags || []).some((g) => g.toLowerCase() === c.tag.toLowerCase()) &&
        c.tag.toLowerCase().includes(ql));
      // Does an existing tag start with the input? Then do not offer it as "new"
      const prefixExists = allTagCounts().some((c) => c.tag.toLowerCase().startsWith(ql));
      const showNew = q && !prefixExists;
      dd.innerHTML = '';
      if (!items.length && !showNew) { closeDD(); return; }
      for (const c of items) {
        const row = document.createElement('div');
        row.className = 'tag-dd-item';
        row.innerHTML = `<span></span><span class="c">${c.count}×</span>`;
        row.querySelector('span').textContent = c.tag;
        row.onmousedown = (e) => { e.preventDefault(); accept(c.tag); };
        dd.appendChild(row);
      }
      if (showNew) {
        const neu = document.createElement('div');
        neu.className = 'tag-dd-item new';
        neu.textContent = `+ „${q}“ neu anlegen`;
        neu.onmousedown = (e) => { e.preventDefault(); accept(q); };
        dd.appendChild(neu);
        if (!items.length) { items = [{ tag: q }]; }
      }
      if (dd.children.length) {
        dd.style.display = '';
        open = true;
        sel = 0;
        paint();
      } else closeDD();
    };
    const accept = (raw) => {
      let tag = String(raw || '').trim();
      if (!tag) return;
      // Canonicalize: if the tag already exists (case-insensitive), use its spelling
      const canon = allTagCounts().find((c) => c.tag.toLowerCase() === tag.toLowerCase());
      if (canon) tag = canon.tag;
      t.tags = t.tags || [];
      // Case-insensitive dedupe: keep the existing spelling
      const existing = t.tags.find((z) => z.toLowerCase() === tag.toLowerCase());
      if (!existing) t.tags.push(tag);
      patchTaskRemote(t.id, { tags: t.tags || [] });
      input.value = '';
      renderChips();
      wrap.querySelector('.tag-input')?.focus();
    };
    input.oninput = () => { openDD(); toEnd(); };
    input.onfocus = () => { openDD(); toEnd(); };
    input.onkeydown = (e) => {
      if (e.key === ',') { e.preventDefault(); accept(input.value); closeDD(); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        const v = input.value.trim();
        if (open && sel >= 0 && items[sel]) accept(items[sel].tag);
        else if (v) {
          // No accidental duplicates: text that is a prefix of an existing tag is not created anew
          const isPrefix = allTagCounts().some((c) =>
            c.tag.toLowerCase().startsWith(v.toLowerCase()) && c.tag.toLowerCase() !== v.toLowerCase());
          if (!isPrefix) accept(v);
        }
        closeDD();
      }
      else if (e.key === 'Tab') {
        if (open && sel >= 0 && items[sel]) { e.preventDefault(); accept(items[sel].tag); }
        closeDD();
      }
      else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(-1, sel - 1); paint(); }
      else if (e.key === 'Escape' && open) {
        e.preventDefault();
        e.stopPropagation();
        input.value = '';
        closeDD();
      }
      else if (e.key === 'Backspace' && !input.value) {
        if ((t.tags || []).length) {
          t.tags.pop();
          if (!t.tags.length) delete t.tags;
          patchTaskRemote(t.id, { tags: t.tags || [] });
          renderChips();
        }
      }
    };
    input.onblur = () => setTimeout(() => { if (input.value.trim()) accept(input.value); closeDD(); }, 120);
    wrap.onmousedown = (e) => {
      if (!e.target.closest('.chip-x') && !e.target.closest('.tag-dd')) setTimeout(() => input.focus(), 0);
    };
    toEnd();
  };
  renderChips();
}

  return buildTagEditor;
}
