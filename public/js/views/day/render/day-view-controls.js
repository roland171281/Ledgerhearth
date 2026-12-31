'use strict';

/**
 * Day-view task/project pickers and date navigation controls.
 */

/** Installs day-view picker and navigation controls for one render. */
export function installDayViewControls(__ctx, __lc) {
  
    
      // Project time: add a project as a diary extra, then edit title/hours inline.
      __lc.projectTimeToggle = __ctx.$('#project-time-toggle');
  
  
      __lc.projectTimePanel = __ctx.$('#project-time-panel');
  
  
      __lc.projectTimeSearch = __ctx.$('#project-time-search');
  
  
      __lc.projectTimeList = __ctx.$('#project-time-list');
  
  
      __lc.renderProjectTimeList = (query = '') => {
        const ql = String(query || '').trim().toLowerCase();
        __lc.projectTimeList.innerHTML = '';
        for (const project of (__ctx.getData().projects || []).filter((p) => !ql || p.name.toLowerCase().includes(ql))) {
          const item = document.createElement('div');
          item.className = 'add-item';
          item.innerHTML = `<span class="t"></span>`;
          item.querySelector('.t').textContent = project.name;
          item.onclick = () => {
            const day = __ctx.getData().days[__lc.dateStr] || (__ctx.getData().days[__lc.dateStr] = { notes: '' });
            day.extras = day.extras || [];
            const ex = { id: __ctx.uid(), title: project.name, hours: 0, projectId: project.id };
            day.extras.push(ex);
            __ctx.api.addExtra(__lc.dateStr, ex).catch((e) => console.error('[addExtra]', e));
            __lc.projectTimePanel.style.display = 'none';
            __ctx.render();
          };
          __lc.projectTimeList.appendChild(item);
        }
        if (!__lc.projectTimeList.children.length) __lc.projectTimeList.innerHTML = `<div class="add-empty">${__ctx.tr('Keine Projekte gefunden.')}</div>`;
      };
  
  
      __lc.projectTimeToggle.onclick = () => {
        const show = __lc.projectTimePanel.style.display === 'none';
        __lc.projectTimePanel.style.display = show ? '' : 'none';
        if (show) {
          __lc.projectTimeSearch.value = '';
          __lc.renderProjectTimeList('');
          __lc.projectTimeSearch.focus();
        }
      };
  
  
      __lc.projectTimeSearch.oninput = () => __lc.renderProjectTimeList(__lc.projectTimeSearch.value);
  
  
    
      // Picker: text search + expandable categories (WORKING ON first, then a divider)
      __lc.GROUP_ORDER = ['working', 'inbox', 'backlog', 'waiting', 'done'];
  
  
      __lc.panel = __ctx.$('#add-panel');
  
  
      __lc.toggle = __ctx.$('#add-toggle');
  
  
      __lc.search = __ctx.$('#add-search');
  
  
      __lc.groupsEl = __ctx.$('#add-groups');
  
  
    
      __lc.renderAddGroups = (q) => {
        const ql = (q || '').trim().toLowerCase();
        // Do not offer tasks that are already visible in this day view. For today
        // that includes the planning groups (overdue/due/working/worked), not only
        // tasks with logged hours.
        const visible = __lc.isToday
          ? [...__lc.todayGroups.overdue, ...__lc.todayGroups.dueToday, ...__lc.todayGroups.working, ...__lc.todayGroups.worked, ...__lc.worked]
          : __lc.worked;
        const taken = new Set([...visible, ...__lc.done].map((t) => t.id));
        __lc.groupsEl.innerHTML = '';
        __lc.GROUP_ORDER.forEach((gid, idx) => {
          const meta = __ctx.LISTS.find((l) => l.id === gid);
          const tasks = __ctx.getData().tasks
            .filter((t) => t.list === gid && !taken.has(t.id))
            .filter((t) => !ql || (t.title || '').toLowerCase().includes(ql))
            .sort(__ctx.byPriority);
          if (ql && !tasks.length) return; // bei Suche nur Gruppen mit Treffern zeigen
          const grp = document.createElement('div');
          const open = ql ? true : gid === 'working'; // WORKING ON zuerst ausgeklappt, bei Suche alles
          grp.className = 'add-group' + (open ? ' open' : '');
          const head = document.createElement('div');
          head.className = 'add-group-head';
          head.innerHTML = `<span class="caret-mini">${open ? '▾' : '▸'}</span><span>${__ctx.iconSvg(meta.icon, `icon-${meta.color} button-icon`)} ${meta.name}</span><span class="kcount">${tasks.length}</span>`;
          const list = document.createElement('div');
          list.className = 'add-group-list';
          list.style.display = open ? '' : 'none';
          if (!tasks.length) {
            list.innerHTML = '<div class="add-empty">keine Treffer</div>';
          } else {
            for (const t of tasks) {
              const item = document.createElement('div');
              item.className = 'add-item';
              item.innerHTML = `<span class="t"></span><span class="prio ${__ctx.prioClass(t.priority)}">P${t.priority || 5}</span>`;
              item.querySelector('.t').textContent = t.title;
              item.onclick = () => {
                __ctx.toggleWorkDay(t, __lc.dateStr, true);
                __ctx.render();
              };
              list.appendChild(item);
            }
          }
          head.onclick = () => {
            const isOpen = grp.classList.toggle('open');
            list.style.display = isOpen ? '' : 'none';
            head.querySelector('.caret-mini').textContent = isOpen ? '▾' : '▸';
          };
          grp.appendChild(head);
          grp.appendChild(list);
          __lc.groupsEl.appendChild(grp);
          if (gid === 'working') {
            const div = document.createElement('div');
            div.className = 'add-divider';
            __lc.groupsEl.appendChild(div);
          }
        });
        // Project tasks are a second, explicit source for time booking. They are
        // grouped by project and never enter the personal GTD lists.
        const projects = (__ctx.getData().projects || []);
        const projectGroups = [];
        for (const project of projects) {
          const projectMatch = !ql || String(project.name || '').toLowerCase().includes(ql);
          const tasks = __ctx.getData().tasks
            .filter((t) => t.projectId === project.id && !taken.has(t.id))
            .filter((t) => projectMatch || (t.title || '').toLowerCase().includes(ql))
            .sort(__ctx.byPriority);
          if (tasks.length) projectGroups.push({ project, tasks });
        }
        if (projectGroups.length) {
          const divider = document.createElement('div');
          divider.className = 'add-divider';
          __lc.groupsEl.appendChild(divider);
          const root = document.createElement('div');
          const rootOpen = !!ql;
          root.className = 'add-group add-project-root' + (rootOpen ? ' open' : '');
          const rootHead = document.createElement('div');
          rootHead.className = 'add-group-head add-project-root-head';
          rootHead.innerHTML = `<span class="caret-mini">${rootOpen ? '▾' : '▸'}</span><span>${__ctx.iconSvg('folder', 'icon-projects button-icon')} ${__ctx.tr('PROJEKTE')}</span><span class="kcount">${projectGroups.length}</span>`;
          const rootList = document.createElement('div');
          rootList.className = 'add-group-list add-project-list';
          rootList.style.display = rootOpen ? '' : 'none';
          for (const { project, tasks } of projectGroups) {
            const projectGroup = document.createElement('div');
            const projectOpen = !!ql;
            projectGroup.className = 'add-group add-project-group' + (projectOpen ? ' open' : '');
            const projectHead = document.createElement('div');
            projectHead.className = 'add-group-head add-project-head';
            projectHead.innerHTML = `<span class="caret-mini">${projectOpen ? '▾' : '▸'}</span><span>${__ctx.iconSvg('folder', 'icon-projects button-icon')} <span class="add-project-name"></span></span><span class="kcount">${tasks.length}</span>`;
            projectHead.querySelector('.add-project-name').textContent = project.name;
            const taskList = document.createElement('div');
            taskList.className = 'add-group-list';
            taskList.style.display = projectOpen ? '' : 'none';
            for (const t of tasks) {
              const item = document.createElement('div');
              item.className = 'add-item';
              item.innerHTML = `<span class="t"></span><span class="add-owner"></span><span class="prio ${__ctx.prioClass(t.priority)}">P${t.priority || 5}</span>`;
              item.querySelector('.t').textContent = t.title || __ctx.tr('(ohne Titel)');
              item.querySelector('.add-owner').textContent = t.ownerName || '';
              item.onclick = () => {
                __ctx.toggleWorkDay(t, __lc.dateStr, true);
                __ctx.render();
              };
              taskList.appendChild(item);
            }
            projectHead.onclick = () => {
              const isOpen = projectGroup.classList.toggle('open');
              taskList.style.display = isOpen ? '' : 'none';
              projectHead.querySelector('.caret-mini').textContent = isOpen ? '▾' : '▸';
            };
            projectGroup.append(projectHead, taskList);
            rootList.appendChild(projectGroup);
          }
          rootHead.onclick = () => {
            const isOpen = root.classList.toggle('open');
            rootList.style.display = isOpen ? '' : 'none';
            rootHead.querySelector('.caret-mini').textContent = isOpen ? '▾' : '▸';
          };
          root.append(rootHead, rootList);
          __lc.groupsEl.appendChild(root);
        }
        if (!__lc.groupsEl.children.length) __lc.groupsEl.innerHTML = '<div class="add-empty">keine Treffer</div>';
      };
  
  
    
      __lc.toggle.onclick = () => {
        const show = __lc.panel.style.display === 'none';
        __lc.panel.style.display = show ? '' : 'none';
        if (show) { __lc.renderAddGroups(''); __lc.search.value = ''; __lc.search.focus(); }
      };
  
  
      __lc.search.oninput = () => __lc.renderAddGroups(__lc.search.value);
  
  
      if (__ctx.pickerOutsideHandler) document.removeEventListener('mousedown', __ctx.pickerOutsideHandler);
  
  
      __ctx.pickerOutsideHandler = (e) => {
        if (__lc.panel.style.display !== 'none' && !__ctx.$('#add-picker').contains(e.target)) __lc.panel.style.display = 'none';
      };
  
  
      document.addEventListener('mousedown', __ctx.pickerOutsideHandler);
  
  
    
      __ctx.$('#d-prev').onclick = () => { __ctx.setView({ type: 'day', date: __lc.prev }); __ctx.render(); };
  
  
      __ctx.$('#d-next').onclick = () => { __ctx.setView({ type: 'day', date: __lc.next }); __ctx.render(); };
  
}
