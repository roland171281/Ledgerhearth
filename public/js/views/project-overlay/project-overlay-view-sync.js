'use strict';

/**
 * Installs project overlay summary text and DOM synchronization.
 */
export function installProjectOverlayViewSync(__ctx) {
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
      const canManage = !!project.capabilities?.manage;
      els.moreMenu.hidden = !canManage;
      els.completeBtn.hidden = !canManage;
      const archived = project.status === 'archived';
      const completed = project.status === 'completed';
      els.completeBtn.disabled = project.status === 'active' && counts.open > 0;
      els.completeBtn.classList.toggle('on', completed);
      els.completeBtn.classList.toggle('archived', archived);
      els.completeLabel.textContent = archived ? __ctx.tr('Archiviert') : completed ? 'Done' : 'Open';
      const statusAction = project.status === 'active' ? __ctx.tr('Projekt abschließen') : __ctx.tr('Projekt wieder öffnen');
      els.completeBtn.title = statusAction;
      if (archived) {
        els.completeBtn.removeAttribute('aria-pressed');
        els.completeBtn.setAttribute('aria-label', __ctx.tr('Projektstatus: archiviert. Zum Wiederöffnen aktivieren'));
      } else {
        els.completeBtn.setAttribute('aria-pressed', String(completed));
        els.completeBtn.setAttribute('aria-label', __ctx.tr('Projektstatus'));
      }
      els.shareBtn.hidden = !canManage;
      els.archiveBtn.hidden = !canManage || project.status === 'archived';
      els.deleteBtn.hidden = !canManage;
      __ctx.renderTasksInto(els.tasksBox, project);
      if (els.comments && !els.comments.contains(document.activeElement)) els.comments._renderComments?.();
    }
  return { descSummaryText, sync };
}
