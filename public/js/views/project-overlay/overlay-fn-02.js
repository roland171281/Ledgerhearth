'use strict';

/**
 * Factory module createProjectOverlay: functions (overlay-fn-02).
 */

export function installOverlayFn02(__ctx) {
  
  
    function openOwnerMenu(trigger, task, canTransfer) {
      document.querySelector('.project-owner-menu')?.remove();
      const project = __ctx.projectById(task.projectId);
      if (!project) return;
      const menu = document.createElement('div');
      menu.className = 'field-menu project-owner-menu';
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('aria-label', __ctx.tr('Eigentümer'));
      const members = project.members || [];
      menu.innerHTML = members.map((m) => {
        const selected = m.id === task.ownerId;
        return `<button type="button" class="field-option${selected ? ' selected' : ''}" role="option" aria-selected="${selected}" data-owner="${m.id}"${!canTransfer ? ' disabled aria-disabled="true"' : ''}><span class="field-check">${selected ? '✓' : ''}</span><span class="field-option-label">${m.displayName || m.username}</span></button>`;
      }).join('');
      document.body.appendChild(menu);
      const r = trigger.getBoundingClientRect();
      menu.style.position = 'fixed';
      menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 220))}px`;
      menu.style.top = `${Math.min(window.innerHeight - 8, r.bottom + 4)}px`;
      menu.style.minWidth = `${Math.max(170, r.width)}px`;
      trigger.setAttribute('aria-expanded', 'true');
      const close = () => {
        menu.remove();
        trigger.setAttribute('aria-expanded', 'false');
        document.removeEventListener('mousedown', outside, true);
      };
      const outside = (e) => { if (!menu.contains(e.target) && !trigger.contains(e.target)) close(); };
      document.addEventListener('mousedown', outside, true);
      menu.onkeydown = (e) => {
        const buttons = [...menu.querySelectorAll('.field-option:not(:disabled)')];
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); trigger.focus(); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const i = buttons.indexOf(document.activeElement);
          const next = e.key === 'ArrowDown' ? Math.min(buttons.length - 1, i + 1) : Math.max(0, i - 1);
          buttons[next]?.focus();
        }
      };
      menu.querySelectorAll('.field-option').forEach((btn) => {
        btn.onclick = () => {
          if (!canTransfer || btn.disabled) return;
          const member = members.find((m) => m.id === btn.dataset.owner);
          if (!member) return;
          task.ownerId = member.id;
          task.ownerName = member.displayName || member.username;
          __ctx.patchTaskRemote(task.id, { ownerId: member.id });
          close();
          __ctx.render();
        };
      });
      menu.querySelector('.field-option[aria-selected="true"]:not(:disabled)')?.focus();
    }
  
  
  
    function makeProjectMiniRow(t, groupKey, canTransfer, project) {
      const row = document.createElement('div');
      row.className = 'mini-task today-task project-mini-task';
      row.classList.toggle('done', !!t.done);
      row.dataset.taskId = t.id;
      row.classList.add(`is-${groupKey}`);
      if (groupKey === 'done') row.classList.add('is-done');
      const due = __ctx.dueBadge(t, { compact: true });
      const listName = __ctx.LISTS.find((l) => l.id === t.list)?.name || t.list;
      const stamp = `<span class="stamp">in ${listName}</span>`;
      const subs = __ctx.subBadge(t);
      const cCount = __ctx.taskCommentCount(t);
      const ownerName = t.ownerName || t.ownerId || '';
      const ownerMember = (project.members || []).find((m) => m.id === t.ownerId);
      const ownerRole = ownerMember?.role || 'editor';
      row.innerHTML = `<div class="check" title="${__ctx.tr('Erledigt')}"></div><span class="prio ${__ctx.prioClass(t.priority)}">P${t.priority || 5}</span><button type="button" class="project-task-owner" data-role="${ownerRole}" aria-haspopup="listbox" aria-expanded="false" title="${__ctx.tr('Eigentümer')}: ${ownerName}">${__ctx.iconSvg('user-round')}<span class="project-task-owner-name"></span></button><span class="t"></span>${stamp}${subs}${due.html}<button class="c-btn${cCount ? ' has-comments' : ''}" title="${__ctx.tr('Kommentare')}" aria-label="${__ctx.tr('Kommentare')}">${__ctx.iconSvg('message-square', 'icon-comments button-icon')}<span class="c-count">${cCount || ''}</span></button>`;
      row.querySelector('.t').textContent = t.title || __ctx.tr('(ohne Titel)');
      row.querySelector('.project-task-owner-name').textContent = ownerName;
      const ownerBtn = row.querySelector('.project-task-owner');
      ownerBtn.onclick = (e) => {
        e.stopPropagation();
        __ctx.openOwnerMenu(ownerBtn, t, canTransfer);
      };
      row.querySelector('.check').onclick = (e) => {
        // Never let a checkbox click fall through to the task row.
        e.stopPropagation();
        const canComplete = project.role !== 'viewer' || t.owned;
        if (!canComplete) return;
        if (t.done) __ctx.reopenTask(t); else __ctx.completeTask(t);
        __ctx.render();
      };
      row.querySelector('.c-btn').onclick = (e) => {
        e.stopPropagation();
        const old = row.nextElementSibling;
        if (old && old.classList && old.classList.contains('mini-comments')) { old.remove(); return; }
        __ctx.insertTaskCommentsPanel(row, t);
      };
      row.onclick = () => __ctx.openTask(t.id);
      return row;
    }
  
  
  
    function renderTasksInto(box, project) {
      box.innerHTML = '';
      const today = __ctx.todayStr();
      const projectTasks = __ctx.getData().tasks.filter((t) => t.projectId === project.id);
      const open = projectTasks.filter((t) => !t.done && t.list !== 'done');
      const done = projectTasks.filter((t) => t.done || t.list === 'done');
      const isOverdue = (t) => !!t.due && t.due < today;
      const isDueToday = (t) => !!t.due && t.due === today;
      const groups = [
        { key: 'overdue', label: __ctx.tr('ÜBERFÄLLIG'), dot: 'danger', tasks: open.filter(isOverdue) },
        { key: 'due', label: __ctx.tr('HEUTE FÄLLIG'), dot: 'warn', tasks: open.filter(isDueToday) },
        { key: 'working', label: __ctx.tr('IN ARBEIT'), dot: 'working', tasks: open.filter((t) => t.list === 'working' && !isOverdue(t) && !isDueToday(t)) },
        { key: 'open', label: __ctx.tr('Offen'), dot: 'accent', tasks: open.filter((t) => t.list !== 'working' && !isOverdue(t) && !isDueToday(t)) },
        { key: 'done', label: __ctx.tr('ERLEDIGT'), dot: 'done', tasks: done },
      ];
      const canTransfer = project.role === 'owner' || project.role === 'editor';
      for (const g of groups) {
        if (!g.tasks.length) continue;
        const group = document.createElement('div');
        group.className = 'today-group project-task-group';
        group.dataset.group = g.key;
        group.innerHTML = `<div class="today-group-head"><span class="today-dot ${g.dot}"></span>${g.label}<span class="today-count">${g.tasks.length}</span></div>`;
        const sorted = __ctx.sortTasks(g.tasks, g.key === 'done' ? 'done' : 'inbox');
        for (const t of sorted) {
          const row = __ctx.makeProjectMiniRow(t, g.key, canTransfer, project);
          group.appendChild(row);
          if (__ctx.showAllTaskComments && __ctx.taskCommentCount(t) > 0) __ctx.insertTaskCommentsPanel(row, t);
        }
        box.appendChild(group);
      }
      if (!projectTasks.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.style.padding = '20px 0';
        empty.textContent = __ctx.tr('Noch keine Aufgaben in diesem Projekt.');
        box.appendChild(empty);
      }
    }

  return { openOwnerMenu, makeProjectMiniRow, renderTasksInto };
}
