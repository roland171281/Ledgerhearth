'use strict';

/**
 * Day-view inline comment panels and their shared toggle state.
 */

/** Installs day-view comment panel behavior. */
export function installDayCommentPanels(__ctx, __lc) {
  
    
      function countCommentTasks() {
        const tasks = __lc.isToday
          ? [...__lc.todayGroups.overdue, ...__lc.todayGroups.dueToday, ...__lc.todayGroups.working,
            ...__lc.todayGroups.worked, ...__lc.worked.filter((t) => t.owned === false && t.projectId), ...__lc.done]
          : [...__lc.worked, ...__lc.done];
        return [...new Map(tasks.map((task) => [task.id, task])).values()]
          .filter((t) => (t.comments || []).some((c) => c.createdAt.startsWith(__lc.dateStr))).length;
      }
  
  
    
      function updateCommentsToggle() {
        const btn = __ctx.$('#day-comments-toggle');
        if (!btn) return;
        const count = __lc.countCommentTasks();
        btn.querySelector('.comments-toggle-count').textContent = count;
        btn.classList.toggle('empty', count === 0);
        __lc.updateHoursTotal?.();
      }
  
  
    
      function openCommentPanel(row, t) {
        const container = row.parentElement;
        if (container.querySelector('.mini-comments[data-for="' + t.id + '"]')) return;
        const panel = document.createElement('div');
        panel.className = 'mini-comments';
        panel.dataset.for = t.id;
        panel.innerHTML = `<div class="mc-list"></div><div class="mc-input-row"><input placeholder="Kommentar … (Enter)"><button title="Hinzufügen">+</button></div>`;
        row.after(panel);
        row.querySelector('.c-btn')?.classList.add('active');
        const renderPanel = () => {
          const list = panel.querySelector('.mc-list');
          list.innerHTML = '';
          const cs = (t.comments || []).filter((c) => c.createdAt.startsWith(__lc.dateStr));
          if (!cs.length) list.innerHTML = '<div class="add-empty">keine Kommentare an diesem Tag</div>';
          for (const c of cs.slice(-5).reverse()) {
            const item = document.createElement('div');
            item.className = 'mc-item';
            const txt = document.createElement('span'); txt.className = 't'; txt.textContent = c.text;
            const stamp = document.createElement('span'); stamp.className = 'stamp'; stamp.textContent = __ctx.fmtTime(c.createdAt);
            const edit = document.createElement('button');
            edit.className = 'comment-edit-btn';
            edit.title = __ctx.tr('Kommentar bearbeiten');
            edit.innerHTML = __ctx.iconSvg('pencil-line', 'button-icon');
            edit.onmousedown = (e) => e.preventDefault();
            edit.onclick = (e) => {
              e.preventDefault();
              e.stopPropagation();
              __ctx.startCommentEdit({ item, comment: c, textEl: txt, rerender: renderPanel });
            };
            const del = document.createElement('button');
            del.className = 'comment-delete-btn';
            del.title = __ctx.tr('Kommentar löschen');
            del.innerHTML = __ctx.iconSvg('trash-2', 'button-icon');
            del.onmousedown = (e) => e.preventDefault();
            del.onclick = (e) => {
              e.preventDefault();
              e.stopPropagation();
              t.comments = (t.comments || []).filter((x) => x.id !== c.id);
              __ctx.api.deleteComment(c.id).catch((err) => console.error('[deleteComment]', err));
              renderPanel();
              __lc.updateCommentsToggle();
            };
            item.append(txt, stamp, edit, del);
            list.appendChild(item);
          }
          const btn = row.querySelector('.c-btn');
          if (btn) { btn.innerHTML = __ctx.iconSvg('message-square', 'icon-comments button-icon') + `<span class="c-count">${cs.length || ''}</span>`; btn.classList.toggle('has-comments', !!cs.length); btn.title = __ctx.tr('Kommentare an diesem Tag'); }
        };
        renderPanel();
        const input = panel.querySelector('input');
        input.focus();
        const add = () => {
          if (!input.value.trim()) return;
          __ctx.addComment(t, input.value, __lc.dateStr);
          input.value = '';
          renderPanel();
          __lc.updateCommentsToggle();
        };
        input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
        panel.querySelector('.mc-input-row button').onclick = add;
        panel.addEventListener('mousedown', (e) => e.stopPropagation());
      }
  
  
    
      function renderAllComments() {
        const roots = [...document.querySelectorAll('#sec-worked, #sec-done')];
        if (!roots.length) return;
        roots.forEach((root) => {
          root.querySelectorAll('.mini-comments').forEach((panel) => panel.remove());
          root.querySelectorAll('.c-btn.active').forEach((button) => button.classList.remove('active'));
        });
        if (!__ctx.showAllComments) return;
        for (const root of roots) {
          for (const row of root.querySelectorAll('.mini-task[data-task-id]')) {
            const task = __ctx.getTask(row.dataset.taskId);
            if ((task?.comments || []).some((comment) => comment.createdAt.startsWith(__lc.dateStr))) {
              __lc.openCommentPanel(row, task);
            }
          }
        }
      }

  return { countCommentTasks, updateCommentsToggle, openCommentPanel, renderAllComments };
}
