'use strict';

/**
 * Project overlay transitions, description lifecycle, and quick-add actions.
 */

/** Installs project-level actions and description lifecycle handlers. */
export function initializeProjectOverlayActions(__ctx, __lc) {


        // Guarded transitions (server re-checks; 409 refreshes the hint/counts)
        __lc.els.completeBtn.onclick = () => {
          if (!__ctx.projectById(__ctx.openId)?.capabilities?.manage) return;
          __ctx.api.completeProject(__ctx.openId).then(__ctx.refresh).catch((e) => { console.error('[completeProject]', e); __ctx.refresh(); });
        };


        __lc.els.reopenBtn.addEventListener('click', () => {
          if (!__ctx.projectById(__ctx.openId)?.capabilities?.manage) return;
          __ctx.api.reopenProject(__ctx.openId).then(__ctx.refresh).catch((e) => console.error('[reopenProject]', e));
        });


        __lc.els.archiveBtn.addEventListener('click', () => {
          if (!__ctx.projectById(__ctx.openId)?.capabilities?.manage) return;
          __ctx.api.archiveProject(__ctx.openId).then(__ctx.refresh).catch((e) => console.error('[archiveProject]', e));
        });


        __lc.els.shareBtn?.addEventListener('click', () => {
          const project = __ctx.projectById(__ctx.openId);
          if (project?.capabilities?.manage) __ctx.openShareDialog(project);
        });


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
          if (!p?.capabilities?.manage) return;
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
}
