'use strict';

import { api } from '../core/api.js';
import { iconSvg } from '../core/icons.js';
import { tr, $ } from '../core/format.js';
import { askConfirm } from '../components/modals.js';

export function createTagsView({ getData, render, openTask, allTagCounts, LISTS, loadAllData }) {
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

  for (const { tag, count, registered } of tags) {
    const row = document.createElement('div');
    row.className = 'tag-admin-row' + (tagsOpen.has(tag.toLowerCase()) ? ' open' : '');
    row.innerHTML = `
      <span class="t"></span>
      <span class="meta">${count} ${count === 1 ? 'Task' : 'Tasks'}</span>
      <button class="adm-project" title="${tr('Als Projekt übernehmen (Tag bleibt erhalten)')}">${iconSvg('folder-plus', 'icon-accent button-icon')}</button>
      ${registered
        ? `<button class="adm-rename" title="${tr('Persönlichen Registry-Eintrag umbenennen')}">${iconSvg('pencil-line', 'icon-accent button-icon')}</button>
           <button class="adm-del" title="${tr('Persönlichen Registry-Eintrag entfernen')}">${iconSvg('trash-2', 'icon-danger button-icon')}</button>`
        : `<button class="adm-register" title="${tr('In persönliche Tag-Registry aufnehmen')}">${iconSvg('tag', 'icon-accent button-icon')}</button>`}
    `;
    row.querySelector('.t').textContent = '#' + tag;
    row.onclick = () => {
      tagsOpen.has(tag.toLowerCase()) ? tagsOpen.delete(tag.toLowerCase()) : tagsOpen.add(tag.toLowerCase());
      render();
    };
    row.querySelector('.adm-rename')?.addEventListener('click', (e) => { e.stopPropagation(); startTagRename(row, tag); });
    row.querySelector('.adm-register')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await api.createTag(tag);
        if (loadAllData) await loadAllData();
      } catch (err) {
        console.error('[createTag]', err);
      }
      render();
    });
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
    row.querySelector('.adm-del')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const removeMsg = tr('Persönlichen Registry-Eintrag "{tag}" entfernen? Die Labels auf Aufgaben bleiben erhalten.', { tag });
      askConfirm(removeMsg, async () => {
        try {
          await api.deleteTag(tag);
          if (loadAllData) await loadAllData();
        } catch (e) {
          console.error('[deleteTag]', e);
        }
        tagsOpen.clear();
        render();
      }, tr('Entfernen'));
    });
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
    const doRename = async () => {
      try {
        await api.renameTag(tag, nn);
        if (loadAllData) await loadAllData();
      } catch (e) {
        console.error('[renameTag]', e);
      }
      tagsOpen.clear();
      render();
    };
    const clash = (getData().tags || []).find((x) => x.toLowerCase() === nn.toLowerCase() && x.toLowerCase() !== tag.toLowerCase());
    if (clash) {
      askConfirm(tr('"{tag}" existiert bereits — die persönlichen Registry-Einträge werden zusammengeführt?', { tag: clash }), doRename, tr('Zusammenführen'));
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
