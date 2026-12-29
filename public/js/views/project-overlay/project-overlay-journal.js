'use strict';

/**
 * Project comment and history panel rendering for the overlay.
 */

export function installProjectOverlayJournal(__ctx) {
  
  
    function buildProjectComments(c, projectId) {
      c.innerHTML = `
        <h3 id="project-comments-toggle" title="${__ctx.tr('Ein-/Ausklappen')}">${__ctx.iconSvg('message-square', 'icon-comments section-icon')}${__ctx.tr('Kommentare')} <span class="kcount" id="project-comments-count">0</span><span class="c-caret">▾</span></h3>
        <div class="c-body">
          <div class="c-list" id="project-comments-list"></div>
          <div class="c-input-row">
            <input id="project-comments-input" placeholder="${__ctx.tr('Kommentar schreiben … (Enter)')}" />
            <button id="project-comments-add" title="${__ctx.tr('Kommentar hinzufügen')}">+</button>
          </div>
        </div>`;
      const render = () => {
        const list = c.querySelector('#project-comments-list');
        if (!list) return;
        const project = __ctx.projectById(projectId);
        const comments = (project && project.comments) || [];
        const count = c.querySelector('#project-comments-count');
        if (count) count.textContent = String(comments.length);
        list.innerHTML = '';
        if (!comments.length) {
          list.innerHTML = `<div class="c-empty">${__ctx.tr('Noch keine Kommentare')}</div>`;
          return;
        }
        for (const co of comments) {
          const item = document.createElement('div');
          item.className = 'c-item';
          item.dataset.commentId = co.id;
          const text = document.createElement('span');
          text.className = 'c-text';
          text.textContent = co.text;
          const stamp = document.createElement('span');
          stamp.className = 'stamp';
          stamp.textContent = __ctx.fmtTime(co.createdAt);
          item.append(text, stamp);
          if (co.canEdit) item.append(...buildProjectCommentActions(item, co, text, render, projectId));
          list.appendChild(item);
        }
      };
      const add = async () => {
        const input = c.querySelector('#project-comments-input');
        const text = input.value.trim();
        if (!text) return;
        input.value = '';
        try {
          const comment = await __ctx.api.addProjectComment(projectId, { text });
          const project = __ctx.projectById(projectId);
          if (project) project.comments = [...(project.comments || []), comment];
          render();
        } catch (e) {
          console.error('[addProjectComment]', e);
          input.value = text;
        }
      };
      c.querySelector('#project-comments-add').onclick = add;
      c.querySelector('#project-comments-input').onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); add(); }
      };
      c.querySelector('#project-comments-toggle').onclick = () => c.classList.toggle('collapsed');
      c._renderComments = render;
      render();
    }

    function buildProjectCommentActions(item, comment, text, rerender, projectId) {
      const edit = document.createElement('button');
      edit.className = 'comment-edit-btn';
      edit.title = __ctx.tr('Kommentar bearbeiten');
      edit.innerHTML = __ctx.iconSvg('pencil-line', 'button-icon');
      edit.onmousedown = (e) => e.preventDefault();
      edit.onclick = (e) => {
        e.preventDefault();
        __ctx.startCommentEdit({ item, comment, textEl: text, rerender, update: __ctx.api.updateProjectComment });
      };
      const del = document.createElement('button');
      del.className = 'mini-x';
      del.title = __ctx.tr('Kommentar löschen');
      del.textContent = '✕';
      del.onclick = async () => {
        del.disabled = true;
        item.querySelector('.project-comment-error')?.remove();
        try {
          await __ctx.api.deleteProjectComment(comment.id);
          const project = __ctx.projectById(projectId);
          if (project) project.comments = (project.comments || []).filter((entry) => entry.id !== comment.id);
          rerender();
        } catch (error) {
          const message = document.createElement('small');
          message.className = 'project-comment-error';
          message.setAttribute('role', 'status');
          message.textContent = __ctx.tr('Fehler: {message}', { message: __ctx.i18n.errorMessage(error) });
          item.appendChild(message);
          del.disabled = false;
        }
      };
      return [edit, del];
    }
  
  
  
    function projectHistoryValue(key, value) {
      if (value === null || value === undefined || value === '') return '—';
      if (key === 'status') return __ctx.tr(value === 'completed' ? 'abgeschlossen' : value === 'archived' ? 'archiviert' : 'aktiv');
      return String(value);
    }
  
  
  
    function buildProjectHistory(c, projectId) {
      c.innerHTML = `
        <h3 id="project-history-toggle" title="${__ctx.tr('Änderungshistorie ein-/ausklappen')}">${__ctx.iconSvg('history', 'icon-history section-icon')}${__ctx.tr('Verlauf')} <span class="kcount" id="project-history-count">…</span><span class="c-caret">▾</span></h3>
        <div class="c-body">
          <div class="h-list" id="project-history-list"><div class="c-empty">${__ctx.tr('Zum Laden aufklappen …')}</div></div>
        </div>`;
      let loaded = false;
      const refresh = async () => {
        const list = c.querySelector('#project-history-list');
        if (!list) return;
        list.innerHTML = `<div class="c-empty">${__ctx.tr('Lade Verlauf …')}</div>`;
        try {
          const { history } = await __ctx.api.getProjectHistory(projectId);
          loaded = true;
          const count = c.querySelector('#project-history-count');
          if (count) count.textContent = String(history.length);
          list.innerHTML = '';
          if (!history.length) {
            list.innerHTML = `<div class="c-empty">${__ctx.tr('Noch keine Änderungen protokolliert')}</div>`;
            return;
          }
          for (const entry of history) {
            const item = document.createElement('div');
            item.className = 'h-item';
            const head = document.createElement('div');
            head.className = 'h-head';
            const meta = document.createElement('span');
            meta.className = 'h-meta';
            meta.textContent = `#${entry.rev} · ${__ctx.fmtTime(entry.changedAt)} · ${entry.actor}`;
            head.appendChild(meta);
            item.appendChild(head);
            const changesBox = document.createElement('div');
            changesBox.className = 'h-changes';
            for (const [key, delta] of Object.entries(entry.changes || {})) {
              const row = document.createElement('div');
              row.className = 'h-change-row';
              const label = document.createElement('b');
              label.textContent = __ctx.tr(__ctx.PROJECT_HISTORY_LABELS[key] || key) + ': ';
              row.appendChild(label);
              if (key === 'description') {
                row.appendChild(__ctx.buildTextDiffEl(delta.old, delta.new));
              } else if (key === 'pages') {
                const fmtPages = (value) => (Array.isArray(value) && value.length
                  ? value.map((p) => p.title || __ctx.tr('Ohne Titel')).join(', ')
                  : '—');
                const value = document.createElement('span');
                value.textContent = `${fmtPages(delta.old)} → ${fmtPages(delta.new)}`;
                row.appendChild(value);
              } else if (key === 'created' || key === 'deleted') {
                const value = document.createElement('span');
                value.textContent = String((key === 'created' ? delta.new : delta.old) || '');
                row.appendChild(value);
              } else {
                const value = document.createElement('span');
                value.textContent = `${__ctx.projectHistoryValue(key, delta.old)} → ${__ctx.projectHistoryValue(key, delta.new)}`;
                row.appendChild(value);
              }
              changesBox.appendChild(row);
            }
            item.appendChild(changesBox);
            list.appendChild(item);
          }
        } catch (err) {
          list.innerHTML = `<div class="c-empty">${__ctx.tr('Fehler: {message}', { message: __ctx.i18n.errorMessage(err) })}</div>`;
        }
      };
      c.querySelector('#project-history-toggle').onclick = () => {
        const collapsed = c.classList.toggle('collapsed');
        if (!collapsed && !loaded) refresh();
      };
      c._refreshHistory = refresh;
      refresh();
    }

  return { buildProjectComments, projectHistoryValue, buildProjectHistory };
}
