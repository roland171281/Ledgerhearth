'use strict';

/**
 * Factory module createProjectOverlay: functions (overlay-fn-04).
 */

export function installOverlayFn04(__ctx) {
  
  
    async function openShareDialog(project) {
      const id = project.id;
      const bd = document.createElement('div');
      bd.className = 'confirm-backdrop project-share-backdrop';
      bd.innerHTML = `
        <div class="confirm-box project-share-box">
          <div class="project-create-title">${__ctx.tr('Projekt teilen')}</div>
          <div class="project-share-members"></div>
          <div class="project-share-add">
            <select data-testid="project-share-user" aria-label="${__ctx.tr('Benutzer')}">
              <option value="">${__ctx.tr('Benutzer auswählen …')}</option>
            </select>
            <select data-testid="project-share-role" aria-label="${__ctx.tr('Rolle')}">
              <option value="editor">${__ctx.tr('Editor')}</option>
              <option value="viewer">${__ctx.tr('Viewer')}</option>
              <option value="owner">${__ctx.tr('Owner')}</option>
            </select>
            <button type="button" data-testid="project-share-submit">${__ctx.tr('Hinzufügen')}</button>
          </div>
          <div class="project-create-error" data-testid="project-share-error" hidden></div>
          <div class="confirm-btns"><button type="button" class="c-no">${__ctx.tr('Schließen')}</button></div>
        </div>`;
      document.body.appendChild(bd);
      const error = bd.querySelector('[data-testid="project-share-error"]');
      const renderMembers = (p) => {
        const box = bd.querySelector('.project-share-members');
        box.innerHTML = '';
        for (const m of p.members || []) {
          const row = document.createElement('div');
          row.className = 'project-share-row';
          const name = document.createElement('span');
          name.className = 'project-share-name';
          name.textContent = m.displayName || m.username;
          const role = document.createElement('select');
          role.innerHTML = ['owner', 'editor', 'viewer'].map((r) => `<option value="${r}"${r === m.role ? ' selected' : ''}>${__ctx.tr(r === 'owner' ? 'Owner' : r === 'editor' ? 'Editor' : 'Viewer')}</option>`).join('');
          role.onchange = async () => {
            try {
              await __ctx.api.updateProjectMember(id, m.id, role.value);
              await __ctx.loadAllData(); __ctx.render();
              renderMembers(__ctx.projectById(id));
            } catch (e) { error.textContent = e.message || __ctx.tr('Rolle konnte nicht geändert werden.'); error.hidden = false; }
          };
          const del = document.createElement('button');
          del.type = 'button'; del.className = 'mini-x'; del.title = __ctx.tr('Mitglied entfernen'); del.textContent = '✕';
          del.onclick = async () => {
            try {
              await __ctx.api.removeProjectMember(id, m.id);
              await __ctx.loadAllData(); __ctx.render();
              renderMembers(__ctx.projectById(id));
            } catch (e) { error.textContent = e.message || __ctx.tr('Mitglied konnte nicht entfernt werden.'); error.hidden = false; }
          };
          row.append(name, role, del);
          box.appendChild(row);
        }
      };
      renderMembers(__ctx.projectById(id) || project);
      const userSelect = bd.querySelector('[data-testid="project-share-user"]');
      const loadCandidates = async () => {
        try {
          const { candidates } = await __ctx.api.listProjectShareCandidates(id);
          const current = userSelect.value;
          userSelect.innerHTML = `<option value="">${__ctx.tr('Benutzer auswählen …')}</option>` +
            candidates.map((u) => `<option value="${u.username}">${u.displayName} (@${u.username})</option>`).join('');
          if (candidates.some((u) => u.username === current)) userSelect.value = current;
        } catch (e) {
          error.textContent = e.message || __ctx.tr('Benutzer konnten nicht geladen werden.'); error.hidden = false;
        }
      };
      loadCandidates();
      const close = () => bd.remove();
      bd.querySelector('.c-no').onclick = close;
      bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });
      bd.querySelector('[data-testid="project-share-submit"]').onclick = async () => {
        const username = bd.querySelector('[data-testid="project-share-user"]').value;
        const role = bd.querySelector('[data-testid="project-share-role"]').value;
        if (!username) return;
        try {
          await __ctx.api.addProjectMember(id, { username, role });
          await __ctx.loadAllData(); __ctx.render();
          renderMembers(__ctx.projectById(id));
          await loadCandidates();
          error.hidden = true;
        } catch (e) { error.textContent = e.message || __ctx.tr('Mitglied konnte nicht hinzugefügt werden.'); error.hidden = false; }
      };
      userSelect.focus();
    }
  
  
  
  
    function descSummaryText(project, activePageId) {
      const pages = project.pages || [];
      if (pages.length) {
        const active = pages.find((p) => p.id === activePageId) || pages[0];
        return `${active?.title || __ctx.tr('Ohne Titel')} · ${__ctx.tr('{count} Seiten', { count: pages.length })}`;
      }
      return __ctx.plainText(project.description)
        ? __ctx.plainText(project.description).slice(0, 150)
        : __ctx.tr('Keine Beschreibung');
    }
  
  
  
    function sync(project) {
      const els = __ctx.dom.els;
      const counts = __ctx.projectCounts(project.id);
      const pct = counts.total ? Math.round((counts.done / counts.total) * 100) : 0;
      if (document.activeElement !== els.title) els.title.value = project.name;
      els.bar.style.width = `${pct}%`;
      els.progress.setAttribute('aria-valuenow', String(pct));
      els.metaText.textContent = __ctx.tr('{done} von {total} erledigt', { done: counts.done, total: counts.total });
      els.taskCount.textContent = String(counts.total);
      const commentTasks = __ctx.countProjectTaskComments(project);
      els.taskCommentsCount.textContent = commentTasks ? String(commentTasks) : '';
      els.taskCommentsToggle.classList.toggle('active', __ctx.showAllTaskComments);
      els.taskCommentsToggle.classList.toggle('empty', commentTasks === 0);
      els.taskCommentsToggle.setAttribute('aria-pressed', String(__ctx.showAllTaskComments));
      els.tasksCard.classList.toggle('collapsed', __ctx.tasksCollapsed);
      els.tasksHead.setAttribute('aria-expanded', String(!__ctx.tasksCollapsed));
      if (els.membersHost) {
        els.membersHost.innerHTML = __ctx.membersPanel(project);
        els.bindMembersPanel?.();
      }
      __ctx.dom?.syncDescription?.(project);
      __ctx.dom?.backlinks?.update?.();
      els.descPreview.textContent = __ctx.descSummaryText(project, __ctx.dom?.getActivePageId?.());
      els.descCard.classList.toggle('collapsed', __ctx.descCollapsed);
      els.descToggle.setAttribute('aria-expanded', String(!__ctx.descCollapsed));
      els.completeBtn.disabled = counts.open > 0 || project.status !== 'active';
      els.reopenBtn.hidden = project.status === 'active';
      els.archiveBtn.hidden = project.status === 'archived';
      __ctx.renderTasksInto(els.tasksBox, project);
      if (els.comments && !els.comments.contains(document.activeElement)) els.comments._renderComments?.();
    }

  return { openShareDialog, descSummaryText, sync };
}
