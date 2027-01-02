'use strict';

/**
 * Installs the existing-task picker and its viewport-aware controls.
 */
export function initializeProjectOverlayTaskPicker(__ctx, __lc) {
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

        __lc.positionExistingPanel = () => {
          if (__lc.existingPanel.style.display === 'none') return;
          const rect = __lc.existingToggle.getBoundingClientRect();
          const margin = 10;
          const gap = 6;
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const width = Math.min(360, Math.max(0, vw - margin * 2));
          __lc.existingPanel.style.width = `${width}px`;
          __lc.existingPanel.style.left = `${Math.min(Math.max(margin, rect.right - width), vw - margin - width)}px`;
          __lc.existingPanel.style.maxHeight = 'none';
          const naturalHeight = Math.ceil(__lc.existingPanel.getBoundingClientRect().height);
          const spaceBelow = vh - rect.bottom - gap - margin;
          const spaceAbove = rect.top - gap - margin;
          const maxViewportHeight = vh - margin * 2;
          const fitsViewport = naturalHeight <= maxViewportHeight;
          let openAbove = false;
          if (naturalHeight <= spaceBelow) openAbove = false;
          else if (naturalHeight <= spaceAbove) openAbove = true;
          else openAbove = spaceAbove > spaceBelow;
          if (fitsViewport) {
            const preferredTop = openAbove ? rect.top - gap - naturalHeight : rect.bottom + gap;
            const top = Math.min(Math.max(margin, preferredTop), vh - margin - naturalHeight);
            __lc.existingPanel.style.top = `${top}px`;
            __lc.existingPanel.style.bottom = 'auto';
            __lc.existingPanel.style.maxHeight = `${naturalHeight}px`;
          } else {
            const available = Math.max(80, openAbove ? spaceAbove : spaceBelow);
            __lc.existingPanel.style.maxHeight = `${Math.min(naturalHeight, available, maxViewportHeight)}px`;
            if (openAbove) {
              __lc.existingPanel.style.top = 'auto';
              __lc.existingPanel.style.bottom = `${vh - rect.top + gap}px`;
            } else {
              __lc.existingPanel.style.top = `${rect.bottom + gap}px`;
              __lc.existingPanel.style.bottom = 'auto';
            }
          }
          __lc.existingPanel.dataset.openAbove = openAbove ? '1' : '0';
        };


        __lc.hideExistingPanel = () => {
          __lc.existingPanel.style.display = 'none';
          __lc.detachPickerListeners();
        };


        __lc.showExistingPanel = () => {
          __lc.existingPanel.style.display = '';
          __lc.existingSearch.value = '';
          __lc.renderExistingGroups('');
          __lc.positionExistingPanel();
          __lc.existingSearch.focus({ preventScroll: true });
          requestAnimationFrame(__lc.positionExistingPanel);
          __lc.detachPickerListeners();
          const ac = new AbortController();
          __lc.pickerListeners = ac;
          window.addEventListener('resize', __lc.positionExistingPanel, { signal: ac.signal });
          document.addEventListener('scroll', (e) => {
            if (e.target !== __lc.existingPanel && !(e.target instanceof Node && __lc.existingPanel.contains(e.target))) {
              __lc.positionExistingPanel();
            }
          }, { capture: true, passive: true, signal: ac.signal });
          document.addEventListener('pointerdown', (e) => {
            if (!__lc.existingPanel.contains(e.target) && !__lc.existingToggle.contains(e.target)) __lc.hideExistingPanel();
          }, { capture: true, signal: ac.signal });
          __lc.existingPanel.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !e.defaultPrevented) {
              e.preventDefault();
              e.stopPropagation();
              __lc.hideExistingPanel();
              __lc.existingToggle.focus();
            }
          }, { signal: ac.signal });
        };


        __lc.existingToggle.onclick = () => {
          if (__lc.existingPanel.style.display === 'none') __lc.showExistingPanel();
          else __lc.hideExistingPanel();
        };


        __lc.existingSearch.oninput = () => {
          __lc.renderExistingGroups(__lc.existingSearch.value);
          __lc.positionExistingPanel();
        };
}
