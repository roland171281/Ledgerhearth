'use strict';

/**
 * Creates the project overlay shell and its primary controls.
 */

/** Runs extracted nested initialization statements. */
export function initializeProjectOverlayShell(__ctx, __lc) {
  
        __lc.root = document.createElement('div');
  
  
        __lc.root.id = 'project-overlay-root';
  
  
        __lc.root.className = 'overlay-backdrop project-backdrop' + (__lc.project.capabilities?.editTasks ? '' : ' project-read-only');
  
  
        __lc.root.innerHTML = `
          <div class="overlay-card project-overlay-card" data-testid="project-overlay" role="dialog" aria-modal="true" aria-label="${__ctx.tr('Projekt')}">
            <div class="overlay-head project-head">
              <div class="project-title-block">
                <div class="project-title-pill field-pill">
                  <span class="project-title-folder">${__ctx.iconSvg('folder')}</span>
                  <span class="field-label">${__ctx.tr('Titel')}</span>
                  <input class="project-title-input" data-testid="project-title" value="" aria-label="${__ctx.tr('Projektname')}" />
                </div>
              </div>
              <div class="project-head-actions">
                <div class="project-members-host" data-el="membersHost">${__ctx.membersPanel(__lc.project)}</div>
                <div class="project-head-buttons">
                  <button type="button" class="project-search-btn" data-testid="project-content-search" title="${__ctx.tr('In diesem Projekt suchen')}" aria-label="${__ctx.tr('In diesem Projekt suchen')}">${__ctx.iconSvg('search')}</button>
                  <button type="button" class="done-pill project-complete-btn" data-testid="project-complete" aria-label="${__ctx.tr('Projektstatus')}"${__lc.project.capabilities?.manage ? '' : ' hidden'}><span class="pill-check">✓</span><span class="pill-label">Open</span></button>
                  <details class="project-more">
                    <summary title="${__ctx.tr('Mehr')}" aria-label="${__ctx.tr('Mehr')}">⋯</summary>
                    <div class="project-more-menu">
                      <button type="button" class="project-share-btn" data-testid="project-share"${__lc.project.capabilities?.manage ? '' : ' hidden'}>${__ctx.tr('Teilen')}</button>
                      <button type="button" class="project-archive-btn" data-testid="project-archive"${__lc.project.capabilities?.manage ? '' : ' hidden'}>${__ctx.tr('Archivieren')}</button>
                      <button type="button" class="danger-btn" data-testid="project-delete"${__lc.project.capabilities?.manage ? '' : ' hidden'}>${__ctx.tr('Löschen')}</button>
                    </div>
                  </details>
                </div>
                <button type="button" class="back-btn project-close-btn" data-testid="project-close" title="${__ctx.tr('Schließen (Esc)')}" aria-label="${__ctx.tr('Schließen (Esc)')}">×</button>
              </div>
            </div>
            <div class="project-scroll">
              <section class="project-desc-card" data-el="descCard">
                <div class="project-desc-head">
                  <button type="button" class="project-desc-toggle" data-el="descToggle" aria-expanded="true">
                    <span class="project-desc-caret">▾</span>
                    <span class="project-desc-title">${__ctx.tr('Beschreibung')}</span>
                    <span class="project-desc-preview" data-el="descPreview"></span>
                  </button>
                  <button type="button" class="project-desc-edit" data-el="descEditToggle" data-testid="project-description-edit-toggle" hidden></button>
                  <button type="button" class="project-desc-max" data-el="descMax" title="${__ctx.tr('Beschreibung maximieren')}" aria-label="${__ctx.tr('Beschreibung maximieren')}">${__ctx.iconSvg('maximize-2')}</button>
                </div>
                <div class="project-desc-body" data-testid="project-description"></div>
              </section>
              <section class="day-card dc-work project-tasks" data-el="tasksCard">
                <div class="day-card-head" data-el="tasksHead" role="button" tabindex="0">
                  <span class="dc-chev" aria-hidden="true">▾</span>
                  <h3>${__ctx.tr('AUFGABEN')}</h3>
                  <span class="project-task-progress">
                    <span class="project-progress project-progress-sm" data-el="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="${__ctx.tr('Fortschritt')}">
                      <span class="project-progress-bar" data-el="bar"></span>
                    </span>
                    <span class="project-meta" data-el="metaText"></span>
                  </span>
                  <span class="dc-spacer"></span>
                  <button type="button" class="pill comments-toggle" data-el="taskCommentsToggle" aria-pressed="false" title="${__ctx.tr('Alle Kommentare ein-/ausblenden')}">${__ctx.iconSvg('message-square', 'icon-comments button-icon')} ${__ctx.tr('Kommentare')}<span class="comments-toggle-count" data-el="taskCommentsCount"></span></button>
                  <button type="button" class="project-desc-max project-tasks-max" data-el="tasksMax" title="${__ctx.tr('Aufgaben maximieren')}" aria-label="${__ctx.tr('Aufgaben maximieren')}">${__ctx.iconSvg('maximize-2')}</button>
                </div>
                <div class="day-card-body">
                  <div class="project-add-row">
                    <input data-testid="project-quick-add" placeholder="${__ctx.tr('Neue Aufgabe in diesem Projekt … (Enter)')}" autocomplete="off" spellcheck="false" />
                    <div class="add-picker project-existing-picker" data-el="existingPicker">
                      <button type="button" class="add-toggle" data-el="existingToggle">${__ctx.tr('+ Bestehende Aufgabe hinzufügen …')}</button>
                      <div class="add-panel" data-el="existingPanel" style="display:none">
                        <input data-el="existingSearch" placeholder="${__ctx.tr('Suchen …')}" autocomplete="off" spellcheck="false" />
                        <div data-el="existingGroups"></div>
                      </div>
                    </div>
                  </div>
                  <div data-el="tasksBox"></div>
                </div>
              </section>
              <div class="overlay-sections">
                <div class="comments-block overlay-comments collapsed" data-el="comments"></div>
                <div class="comments-block overlay-history collapsed" data-el="history"></div>
                <div class="comments-block overlay-comments overlay-backlinks collapsed" data-el="backlinks"></div>
              </div>
            </div>
          </div>`;
  
  
        document.body.appendChild(__lc.root);
  
  
    
        __lc.q = (sel) => __lc.root.querySelector(sel);
  
  
        __lc.els = {
          titleBlock: __lc.q('.project-title-block'),
          title: __lc.q('[data-testid="project-title"]'),
          completeBtn: __lc.q('[data-testid="project-complete"]'),
          completeLabel: __lc.q('[data-testid="project-complete"] .pill-label'),
          moreMenu: __lc.q('.project-more'),
          projectSearch: __lc.q('[data-testid="project-content-search"]'),
          shareBtn: __lc.q('[data-testid="project-share"]'),
          archiveBtn: __lc.q('[data-testid="project-archive"]'),
          deleteBtn: __lc.q('[data-testid="project-delete"]'),
          progress: __lc.q('[data-el="progress"]'),
          bar: __lc.q('[data-el="bar"]'),
          metaText: __lc.q('[data-el="metaText"]'),
          tasksCard: __lc.q('[data-el="tasksCard"]'),
          tasksHead: __lc.q('[data-el="tasksHead"]'),
          tasksMax: __lc.q('[data-el="tasksMax"]'),
          membersHost: __lc.q('[data-el="membersHost"]'),
          taskCommentsToggle: __lc.q('[data-el="taskCommentsToggle"]'),
          taskCommentsCount: __lc.q('[data-el="taskCommentsCount"]'),
          descCard: __lc.q('[data-el="descCard"]'),
          descToggle: __lc.q('[data-el="descToggle"]'),
          descEditToggle: __lc.q('[data-el="descEditToggle"]'),
          descMax: __lc.q('[data-el="descMax"]'),
          descPreview: __lc.q('[data-el="descPreview"]'),
          backlinks: __lc.q('[data-el="backlinks"]'),
          descAddPage: null,
          tasksBox: __lc.q('[data-el="tasksBox"]'),
          comments: __lc.q('[data-el="comments"]'),
          history: __lc.q('[data-el="history"]'),
        };
  
  
        __lc.els.title.value = __lc.project.name;
  
  
        __ctx.descCollapsed = !__lc.hasDescriptionContent(__lc.project.description) && !(__lc.project.pages || []).length;
  
  
    
        __lc.root.addEventListener('mousedown', (e) => { if (e.target === __lc.root) __ctx.close(); });
  
  
        __lc.q('[data-testid="project-close"]').onclick = () => __ctx.close();
  
  
    
        // Description can collapse to a short preview, like the HEUTE cards.
        const toggleDescriptionCard = () => {
          __ctx.descCollapsed = !__ctx.descCollapsed;
          __lc.els.descCard.classList.toggle('collapsed', __ctx.descCollapsed);
          __lc.els.descToggle.setAttribute('aria-expanded', String(!__ctx.descCollapsed));
          __lc.updateDescSizeClass();
          if (!__ctx.descCollapsed) __lc.els.descCard.querySelector('.editor')?.focus();
          else __lc.els.descToggle.focus();
        };
        __lc.els.descToggle.onclick = toggleDescriptionCard;
        __lc.els.descCard.querySelector('.project-desc-head').addEventListener('click', (event) => {
          if (event.target.closest('button')) return;
          toggleDescriptionCard();
        });
  
  
        __lc.els.descMax.onclick = (e) => {
          e.stopPropagation();
          __ctx.descCollapsed = false;
          __lc.els.descCard.classList.remove('collapsed');
          __lc.els.descToggle.setAttribute('aria-expanded', 'true');
          const maximized = __lc.els.descCard.classList.toggle('maximized');
          const label = maximized ? __ctx.tr('Beschreibung verkleinern') : __ctx.tr('Beschreibung maximieren');
          __lc.els.descMax.innerHTML = __ctx.iconSvg(maximized ? 'minimize-2' : 'maximize-2');
          __lc.els.descMax.title = label;
          __lc.els.descMax.setAttribute('aria-label', label);
          if (maximized) __lc.els.descCard.querySelector('.editor')?.focus();
        };


        __lc.els.projectSearch.onclick = () => __ctx.openContentSearch?.(__ctx.openId);

        const closeMoreOnOutside = (event) => {
          if (__lc.els.moreMenu.open && !__lc.els.moreMenu.contains(event.target)) __lc.els.moreMenu.open = false;
        };
        document.addEventListener('pointerdown', closeMoreOnOutside, true);
        __lc.disposeMenu = () => document.removeEventListener('pointerdown', closeMoreOnOutside, true);
  
  
    
        __lc.toggleTasks = () => {
          __ctx.tasksCollapsed = !__ctx.tasksCollapsed;
          __lc.els.tasksCard.classList.toggle('collapsed', __ctx.tasksCollapsed);
          __lc.els.tasksHead.setAttribute('aria-expanded', String(!__ctx.tasksCollapsed));
        };
  
  
        __lc.els.tasksHead.onclick = __lc.toggleTasks;
  
  
        __lc.els.tasksHead.onkeydown = (e) => {
          if (e.target !== __lc.els.tasksHead) return;
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); __lc.toggleTasks(); }
        };
  
  
        __lc.els.tasksMax.onclick = (e) => {
          e.stopPropagation();
          if (__ctx.tasksCollapsed) {
            __ctx.tasksCollapsed = false;
            __lc.els.tasksCard.classList.remove('collapsed');
            __lc.els.tasksHead.setAttribute('aria-expanded', 'true');
          }
          const maximized = __lc.els.tasksCard.classList.toggle('maximized');
          const label = maximized ? __ctx.tr('Aufgaben verkleinern') : __ctx.tr('Aufgaben maximieren');
          __lc.els.tasksMax.innerHTML = __ctx.iconSvg(maximized ? 'minimize-2' : 'maximize-2');
          __lc.els.tasksMax.title = label;
          __lc.els.tasksMax.setAttribute('aria-label', label);
        };

        __lc.restoreMaximizedCard = () => {
          const button = __lc.els.descCard.classList.contains('maximized')
            ? __lc.els.descMax
            : __lc.els.tasksCard.classList.contains('maximized') ? __lc.els.tasksMax : null;
          if (!button) return false;
          button.click();
          return true;
        };
  
  
        __lc.els.taskCommentsToggle.onclick = (e) => {
          e.stopPropagation();
          __ctx.showAllTaskComments = !__ctx.showAllTaskComments;
          __ctx.render();
        };
  
  
    
        // Title editing (commit on Enter/blur, like tag rename)
        __lc.titleCommitted = false;
  
  
        __lc.commitTitle = () => {
          if (__lc.titleCommitted) return;
          __lc.titleCommitted = true;
          const p = __ctx.projectById(__ctx.openId);
          const name = __lc.els.title.value.trim();
          if (!p || !name || name === p.name) { if (p) __lc.els.title.value = p.name; return; }
          __ctx.api.patchProject(p.id, { name }).then(__ctx.refresh).catch((e) => { console.error('[patchProject]', e); __ctx.refresh(); });
        };
  
  
        __lc.els.title.onkeydown = (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') { e.preventDefault(); __lc.els.title.blur(); }
          if (e.key === 'Escape') { const p = __ctx.projectById(__ctx.openId); if (p) __lc.els.title.value = p.name; __lc.els.title.blur(); }
        };
  
  
        __lc.els.title.onblur = () => { __lc.titleCommitted = false; __lc.commitTitle(); };
  
}
