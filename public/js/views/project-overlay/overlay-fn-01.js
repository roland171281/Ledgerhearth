'use strict';

/**
 * Factory module createProjectOverlay: functions (overlay-fn-01).
 */

export function installOverlayFn01(__ctx) {
  
  
    function plainText(html) {
      const node = document.createElement('div');
      node.innerHTML = String(html || '').replace(/<\/(p|div|li|h[1-6]|ul|ol)>/gi, '$& ');
      return (node.textContent || '').replace(/\s+/g, ' ').trim();
    }
  
  
  
    function initials(name) {
      return String(name || '?').trim().split(/\s+/).map((x) => x[0] || '').slice(0, 2).join('').toUpperCase();
    }
  
  
    function ownerColor(name) {
      let h = 0;
      for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      return __ctx.OWNER_COLORS[h % __ctx.OWNER_COLORS.length];
    }
  
  
  
    function membersPanel(project) {
      const members = project.members || [];
      if (!members.length) return '';
      const owner = project.capabilities?.manage;
      const chips = members.map((m) => {
        const role = m.role === 'owner' ? __ctx.tr('Owner') : m.role === 'editor' ? __ctx.tr('Editor') : __ctx.tr('Viewer');
        return `<span class="project-member-chip" data-role="${m.role}" title="${m.displayName || m.username} (${role})">${__ctx.iconSvg('user-round', 'project-member-icon')}<span>${m.displayName || m.username}</span></span>`;
      }).join('');
      return `<div class="project-members-panel" data-el="membersPanel" title="${owner ? __ctx.tr('Mitglieder verwalten') : __ctx.tr('Projektmitglieder')}"${owner ? ' role="button" tabindex="0"' : ''}>
        <span class="project-members-icon">${__ctx.iconSvg('users')}</span><span class="project-members-sep"></span><span class="project-member-chips">${chips}</span>
      </div>`;
    }
  
  
  
    async function refresh() {
      await __ctx.loadAllData();
      __ctx.render();
    }
  
  
  
    function flushDescription() {
      if (__ctx.descTimer) { clearTimeout(__ctx.descTimer); __ctx.descTimer = null; }
      if (__ctx.pendingDesc === null) return Promise.resolve();
      const { id, html } = __ctx.pendingDesc;
      __ctx.pendingDesc = null;
      return __ctx.api.patchProject(id, { description: html })
        .catch((e) => console.error('[patchProject description]', e));
    }
  
  
  
    function scheduleDescription(id, html) {
      __ctx.pendingDesc = { id, html };
      if (__ctx.descTimer) clearTimeout(__ctx.descTimer);
      __ctx.descTimer = setTimeout(() => {
        __ctx.descTimer = null;
        const pending = __ctx.pendingDesc;
        __ctx.pendingDesc = null;
        if (pending) {
          __ctx.api.patchProject(pending.id, { description: pending.html })
            .catch((e) => console.error('[patchProject description]', e));
        }
      }, 600);
    }
  
  
  
    function open(id) {
      if (__ctx.openId && __ctx.openId !== id) { __ctx.flushDescription(); __ctx.dom?.flushPages?.(); }
      __ctx.openId = id;
      __ctx.render();
    }
  
  
  
    function close() {
      __ctx.flushDescription();
      __ctx.dom?.flushPages?.();
      __ctx.openId = null;
      document.body.classList.remove('project-overlay-open');
      __ctx.render();
    }
  
  
  
    function isOpen() { return !!__ctx.openId; }
  
  
    function getOpenId() { return __ctx.openId; }
  
  
  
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

  return { plainText, initials, ownerColor, membersPanel, refresh, flushDescription, scheduleDescription, open, close, isOpen, getOpenId, taskCommentCount, countProjectTaskComments, updateTaskCommentButton, insertTaskCommentsPanel };
}
