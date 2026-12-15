'use strict';

import { api } from '../core/api.js';
import { iconSvg } from '../core/icons.js';
import { tr, $ } from '../core/format.js';
import { askConfirm } from '../components/modals.js';

export function createTagsView({ getData, getFilterTags, setFilterTags, render, openTask, allTagCounts, LISTS, loadAllData }) {
let tagsSearch = '';
const tagsOpen = new Set();

function renderTags(main) {
  const all = allTagCounts();
  const q = tagsSearch.trim().toLowerCase();
  const tags = q ? all.filter((x) => x.tag.toLowerCase().includes(q)) : all;

  main.innerHTML = `
    <h1>${iconSvg('tag', 'icon-tags title-icon')}TAGS</h1>
    <div class="subtitle">${tags.length} ${tr(tags.length === 1 ? 'Tag' : 'Tags')}${q ? tr(' (gefiltert aus {n})', { n: all.length }) : ''}</div>
    <div class="search-row">
      <span class="search-icon">${iconSvg('search', 'icon-search')}</span>
      <input id="tags-search" placeholder="${tr('Tags durchsuchen …')}" autocomplete="off" spellcheck="false" />
    </div>
    <div class="tag-admin-list" id="tag-admin-list"></div>
    <div class="empty-state" style="display:none">${tr('Keine Tags gefunden.')}</div>
  `;

  const searchInput = $('#tags-search');
  searchInput.value = tagsSearch;
  let caret = null;
  searchInput.oninput = () => {
    tagsSearch = searchInput.value;
    caret = searchInput.selectionStart;
    render();
    const inp = $('#tags-search');
    if (inp) { inp.focus(); inp.setSelectionRange(caret, caret); }
  };
  searchInput.onkeydown = (e) => { if (e.key === 'Escape') { tagsSearch = ''; render(); } };

  const list = $('#tag-admin-list');
  if (!tags.length) {
    main.querySelector('.empty-state').style.display = '';
    return;
  }

  const tasksWithTag = (tag) => getData().tasks.filter((t) => (t.tags || []).some((g) => g.toLowerCase() === tag.toLowerCase()));

  for (const { tag, count } of tags) {
    const row = document.createElement('div');
    row.className = 'tag-admin-row' + (tagsOpen.has(tag.toLowerCase()) ? ' open' : '');
    row.innerHTML = `
      <span class="t"></span>
      <span class="meta">${count} ${count === 1 ? 'Task' : 'Tasks'}</span>
      <button class="adm-project" title="${tr('Als Projekt übernehmen (Tag bleibt erhalten)')}">${iconSvg('folder-plus', 'icon-accent button-icon')}</button>
      <button class="adm-rename" title="${tr('Umbenennen (Name eines vorhandenen Tags = zusammenführen)')}">${iconSvg('pencil-line', 'icon-accent button-icon')}</button>
      <button class="adm-del" title="${tr('Tag von allen Aufgaben entfernen')}">${iconSvg('trash-2', 'icon-danger button-icon')}</button>
    `;
    row.querySelector('.t').textContent = '#' + tag;
    row.onclick = () => {
      tagsOpen.has(tag.toLowerCase()) ? tagsOpen.delete(tag.toLowerCase()) : tagsOpen.add(tag.toLowerCase());
      render();
    };
    row.querySelector('.adm-rename').onclick = (e) => { e.stopPropagation(); startTagRename(row, tag); };
    row.querySelector('.adm-project').onclick = (e) => {
      e.stopPropagation();
      const tagged = tasksWithTag(tag);
      const open = tagged.filter((t) => !t.done && t.list !== 'done').length;
      const existing = (getData().projects || []).find(
        (p) => p.status === 'active' && p.name.toLowerCase() === tag.toLowerCase());
      const msg = existing
        ? tr('Tag „{tag}“ dem vorhandenen Projekt „{tag}“ zuordnen? {open} offene / {count} Aufgabe(n) werden zugeordnet, der Tag bleibt erhalten.', { tag, open, count: tagged.length })
        : tr('Aus Tag „{tag}“ ein Projekt machen? {open} offene / {count} Aufgabe(n) werden zugeordnet, der Tag bleibt erhalten.', { tag, open, count: tagged.length });
      askConfirm(msg, async () => {
        try {
          let project = existing;
          if (!project) project = await api.createProject({ name: tag });
          for (const t of tagged) {
            t.projectId = project.id;
            await api.patchTask(t.id, { projectId: project.id }).catch((err) => console.error('[convertTag]', err));
          }
          if (loadAllData) await loadAllData();
        } catch (err) {
          console.error('[convertTag]', err);
        }
        render();
      }, tr('Projekt zuordnen'));
    };
    row.querySelector('.adm-del').onclick = (e) => {
      e.stopPropagation();
      const removeMsg = count > 0
        ? tr('Tag "{tag}" von {count} Aufgabe(n) entfernen?', { tag, count })
        : tr('Tag "{tag}" entfernen?', { tag });
      askConfirm(removeMsg, () => {
        for (const t of getData().tasks) {
          t.tags = (t.tags || []).filter((g) => g.toLowerCase() !== tag.toLowerCase());
          if (!t.tags.length) delete t.tags;
        }
        // Registry: remove the tag permanently
        getData().tags = (getData().tags || []).filter((g) => g.toLowerCase() !== tag.toLowerCase());
        setFilterTags(getFilterTags().filter((g) => g.toLowerCase() !== tag.toLowerCase()));
        tagsOpen.clear();
        api.deleteTag(tag).catch((e) => console.error('[deleteTag]', e));
        render();
      }, tr('Entfernen'));
    };
    list.appendChild(row);

    if (tagsOpen.has(tag.toLowerCase())) {
      for (const t of tasksWithTag(tag)) {
        const mini = document.createElement('div');
        mini.className = 'tag-admin-task';
        mini.innerHTML = `<span class="t"></span><span class="meta">${LISTS.find((l) => l.id === t.list)?.name || t.list}</span>`;
        mini.querySelector('.t').textContent = t.title;
        mini.onclick = (e) => { e.stopPropagation(); openTask(t.id); };
        list.appendChild(mini);
      }
    }
  }
}

function startTagRename(row, tag) {
  const tEl = row.querySelector('.t');
  if (!tEl || row.querySelector('.rename-input')) return;
  const input = document.createElement('input');
  input.className = 'rename-input';
  input.value = tag;
  tEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    const nn = input.value.trim();
    if (!nn || nn.toLowerCase() === tag.toLowerCase()) { render(); return; }
    const doRename = () => {
      // Rename in the registry too (merging = dedupe)
      const seenReg = new Set();
      getData().tags = (getData().tags || [])
        .map((g) => (g.toLowerCase() === tag.toLowerCase() ? nn : g))
        .filter((g) => { const k = g.toLowerCase(); if (seenReg.has(k)) return false; seenReg.add(k); return true; });
      // Rename; target already exists (case-insensitive) = merge
      for (const t of getData().tasks) {
        if (!(t.tags || []).some((g) => g.toLowerCase() === tag.toLowerCase())) continue;
        const seen = new Set();
        t.tags = (t.tags || [])
          .map((g) => (g.toLowerCase() === tag.toLowerCase() ? nn : g))
          .filter((g) => { const k = g.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
      }
      setFilterTags(getFilterTags().map((g) => (g.toLowerCase() === tag.toLowerCase() ? nn : g)));
      tagsOpen.clear();
      api.renameTag(tag, nn).catch((e) => console.error('[renameTag]', e));
      render();
    };
    const clash = allTagCounts().find((x) => x.tag.toLowerCase() === nn.toLowerCase() && x.tag.toLowerCase() !== tag.toLowerCase());
    if (clash) {
      askConfirm(tr('"{tag}" existiert bereits — die Aufgaben werden zusammengeführt?', { tag: clash.tag }), doRename, tr('Zusammenführen'));
    } else {
      doRename();
    }
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    if (e.key === 'Escape') { done = true; render(); }
  };
  input.onblur = commit;
}

  return renderTags;
}
