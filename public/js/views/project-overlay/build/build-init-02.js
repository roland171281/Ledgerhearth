'use strict';

/**
 * build nested init statements (build-init-02).
 */

/** Runs extracted nested initialization statements. */
export function runBuildInit02(__ctx, __lc) {
  
    
        // Guarded transitions (server re-checks; 409 refreshes the hint/counts)
        __lc.els.completeBtn.onclick = () => {
          __ctx.api.completeProject(__ctx.openId).then(__ctx.refresh).catch((e) => { console.error('[completeProject]', e); __ctx.refresh(); });
        };
  
  
        __lc.els.reopenBtn.addEventListener('click', () => {
          __ctx.api.reopenProject(__ctx.openId).then(__ctx.refresh).catch((e) => console.error('[reopenProject]', e));
        });
  
  
        __lc.els.archiveBtn.addEventListener('click', () => {
          __ctx.api.archiveProject(__ctx.openId).then(__ctx.refresh).catch((e) => console.error('[archiveProject]', e));
        });
  
  
        __lc.q('[data-testid="project-share"]')?.addEventListener('click', () => __ctx.openShareDialog(__ctx.projectById(__ctx.openId)));
  
  
        __lc.els.bindMembersPanel = () => {
          const panel = __lc.els.membersHost?.querySelector('[data-el="membersPanel"]');
          panel?.addEventListener('click', () => {
            if (__ctx.projectById(__ctx.openId)?.capabilities?.manage) __ctx.openShareDialog(__ctx.projectById(__ctx.openId));
          });
          panel?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (__ctx.projectById(__ctx.openId)?.capabilities?.manage) __ctx.openShareDialog(__ctx.projectById(__ctx.openId));
            }
          });
        };
  
  
        __lc.els.bindMembersPanel();
  
  
        __lc.q('[data-testid="project-delete"]').onclick = () => {
          const p = __ctx.projectById(__ctx.openId);
          if (!p) return;
          const counts = __ctx.projectCounts(p.id);
          __ctx.askConfirm(
            __ctx.tr('Projekt „{name}“ wirklich löschen? {count} Aufgabe(n) werden vom Projekt abgelöst.', { name: p.name, count: counts.total }),
            () => {
              const id = p.id;
              __ctx.api.deleteProject(id)
                .then(async () => {
                  __ctx.openId = null;
                  __ctx.setView({ type: 'projects' });
                  await __ctx.loadAllData();
                  __ctx.render();
                })
                .catch((e) => console.error('[deleteProject]', e));
            },
            __ctx.tr('Löschen'),
          );
        };
  
  
    
        // Optional description pages: without pages the editor is exactly the
        // single rich-text field from before. With pages, a re-usable tab widget
        // replaces it (owner writes; editors/viewers read).
        __lc.descMode = null;
  
  
        __lc.pagesEditor = null;
  
  
    
        __lc.descResizeObserver = typeof ResizeObserver !== 'undefined'
          ? new ResizeObserver(() => {
              if (!__lc.root.isConnected) { __lc.descResizeObserver.disconnect(); return; }
              __lc.updateDescSizeClass();
            })
          : null;
  
  
        __lc.descResizeObserver?.observe(__lc.q('.project-scroll'));
  
  
    
        __lc.mountDescription(__lc.project);
  
  
    
        // Quick-add into this project (lands in INBOX, project pre-assigned).
        // Clear + keep focus after Enter; the project remains the active context.
        __lc.addInput = __lc.q('[data-testid="project-quick-add"]');

        __lc.els.contentSearch.onclick = () => __ctx.openContentSearch?.(__ctx.openId);
  
  
        __lc.addInput.onkeydown = (e) => {
          if (e.key === 'Escape') return; // let the global Esc staircase close the project
          e.stopPropagation();
          if (e.key !== 'Enter') return;
          const title = __lc.addInput.value.trim();
          if (!title || !__ctx.openId) return;
          const t = __ctx.addTask(title, 'inbox');
          t.projectId = __ctx.openId;
          __ctx.patchTaskRemote(t.id, { projectId: __ctx.openId });
          __lc.addInput.value = '';
          __lc.addInput.focus();
          __ctx.render();
        };
  
  
    
        // Add an existing task to this project (HEUTE-style search picker).
        __lc.existingPicker = __lc.q('[data-el="existingPicker"]');
  
  
        __lc.existingToggle = __lc.q('[data-el="existingToggle"]');
  
  
        __lc.existingPanel = __lc.q('[data-el="existingPanel"]');
  
  
        __lc.existingSearch = __lc.q('[data-el="existingSearch"]');
  
  
        __lc.existingGroups = __lc.q('[data-el="existingGroups"]');
  
  
        __lc.pickerGroupOrder = ['working', 'inbox', 'backlog', 'waiting', 'done'];
  
  
        __lc.renderExistingGroups = (query) => {
          const ql = String(query || '').trim().toLowerCase();
          __lc.existingGroups.innerHTML = '';
          for (const gid of __lc.pickerGroupOrder) {
            const meta = __ctx.LISTS.find((l) => l.id === gid);
            if (!meta) continue;
            const tasks = __ctx.getData().tasks
              .filter((t) => !t._draft && t.list === gid && !t.projectId)
              .filter((t) => !ql || (t.title || '').toLowerCase().includes(ql) || (t.tags || []).some((x) => x.toLowerCase().includes(ql)))
              .sort((a, b) => (Number(a.priority) || 5) - (Number(b.priority) || 5));
            if (!tasks.length) continue;
            const group = document.createElement('div');
            const open = ql ? true : gid === 'working';
            group.className = 'add-group' + (open ? ' open' : '');
            const head = document.createElement('div');
            head.className = 'add-group-head';
            head.innerHTML = `<span class="caret-mini">${open ? '▾' : '▸'}</span><span>${__ctx.iconSvg(meta.icon, `icon-${meta.color} button-icon`)} ${meta.name}</span><span class="kcount">${tasks.length}</span>`;
            const list = document.createElement('div');
            list.className = 'add-group-list';
            list.style.display = open ? '' : 'none';
            for (const t of tasks) {
              const item = document.createElement('div');
              item.className = 'add-item';
              item.innerHTML = `<span class="t"></span><span class="prio">P${Number(t.priority) || 5}</span>`;
              item.querySelector('.t').textContent = t.title || __ctx.tr('(ohne Titel)');
              item.onclick = () => {
                t.projectId = __ctx.openId;
                __ctx.patchTaskRemote(t.id, { projectId: __ctx.openId });
                __lc.hideExistingPanel();
                __lc.existingSearch.value = '';
                __ctx.render();
              };
              list.appendChild(item);
            }
            head.onclick = () => {
              const isOpen = group.classList.toggle('open');
              list.style.display = isOpen ? '' : 'none';
              head.querySelector('.caret-mini').textContent = isOpen ? '▾' : '▸';
              __lc.positionExistingPanel();
            };
            group.append(head, list);
            __lc.existingGroups.appendChild(group);
          }
          if (!__lc.existingGroups.children.length) {
            __lc.existingGroups.innerHTML = `<div class="add-empty">${__ctx.tr('Keine Treffer')}</div>`;
          }
        };
  
  
        __lc.pickerListeners = null;
  
  
        __lc.detachPickerListeners = () => {
          if (__lc.pickerListeners) {
            __lc.pickerListeners.abort();
            __lc.pickerListeners = null;
          }
        };
  
}
