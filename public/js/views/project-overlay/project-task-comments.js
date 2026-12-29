'use strict';

/** Owns task comment counts, controls, and inline comment panels. */
export function installProjectTaskComments(__ctx) {
    function taskCommentCount(t) {
      return (t.comments || []).length;
    }

    function countProjectTaskComments(project) {
      return __ctx.getData().tasks.filter((t) => t.projectId === project.id && __ctx.taskCommentCount(t) > 0).length;
    }

    function updateTaskCommentButton(row, t) {
      const btn = row.querySelector('.c-btn');
      if (!btn) return;
      const count = __ctx.taskCommentCount(t);
      btn.classList.toggle('has-comments', count > 0);
      btn.innerHTML = __ctx.iconSvg('message-square', 'icon-comments button-icon') + `<span class="c-count">${count || ''}</span>`;
      btn.title = __ctx.tr('Kommentare');
    }

    function insertTaskCommentsPanel(row, t) {
      const old = row.nextElementSibling;
      if (old && old.classList && old.classList.contains('mini-comments')) old.remove();
      const panel = document.createElement('div');
      panel.className = 'mini-comments';
      panel.dataset.for = t.id;
      row.after(panel);
      const renderPanel = () => {
        const cs = t.comments || [];
        panel.innerHTML = `<div class="mc-list"></div><div class="mc-input-row"><input placeholder="${__ctx.tr('Kommentar schreiben … (Enter)')}" /><button title="${__ctx.tr('Kommentar hinzufügen')}">+</button></div>`;
        const list = panel.querySelector('.mc-list');
        if (!cs.length) list.innerHTML = `<div class="c-empty">${__ctx.tr('Noch keine Kommentare')}</div>`;
        for (const co of cs) {
          const item = document.createElement('div');
          item.className = 'mc-item';
          const text = document.createElement('span'); text.className = 't'; text.textContent = co.text;
          const stamp = document.createElement('span'); stamp.className = 'stamp'; stamp.textContent = __ctx.fmtTime(co.createdAt);
          const edit = document.createElement('button'); edit.className = 'comment-edit-btn'; edit.title = __ctx.tr('Kommentar bearbeiten'); edit.innerHTML = __ctx.iconSvg('pencil-line', 'button-icon');
          edit.onmousedown = (e) => e.preventDefault();
          edit.onclick = (e) => { e.preventDefault(); __ctx.startCommentEdit({ item, comment: co, textEl: text, rerender: renderPanel }); };
          const del = document.createElement('button'); del.className = 'comment-delete-btn'; del.title = __ctx.tr('Kommentar löschen'); del.innerHTML = __ctx.iconSvg('trash-2', 'button-icon');
          del.onmousedown = (e) => e.preventDefault();
          del.onclick = (e) => {
            e.preventDefault();
            t.comments = (t.comments || []).filter((x) => x.id !== co.id);
            __ctx.api.deleteComment(co.id).catch((err) => console.error('[deleteComment]', err));
            renderPanel();
            __ctx.updateTaskCommentButton(row, t);
          };
          item.append(text, stamp, edit, del);
          list.appendChild(item);
        }
        const input = panel.querySelector('input');
        const add = () => {
          const text = input.value.trim();
          if (!text) return;
          input.value = '';
          __ctx.addComment(t, text);
          renderPanel();
          __ctx.updateTaskCommentButton(row, t);
        };
        input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
        panel.querySelector('.mc-input-row button').onclick = add;
        panel.addEventListener('mousedown', (e) => e.stopPropagation());
        panel.onclick = (e) => e.stopPropagation();
      };
      renderPanel();
      return panel;
    }

  return { taskCommentCount, countProjectTaskComments, updateTaskCommentButton, insertTaskCommentsPanel };
}
