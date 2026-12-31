'use strict';

/**
 * Project overlay description and page behavior.
 */

import { navigateInternal } from '../../core/overlay-stack.js';
import { mountProjectDescriptionOutline } from './project-description-outline.js';
import { mountProjectDescriptionSearch } from './project-description-search.js';

/** Installs extracted nested functions. */
export function installProjectOverlayDescription(__ctx, __lc) {
        __lc.descriptionEditing = false;
        __lc.singleEditor = null;

        function syncDescriptionEditMode(canWrite) {
          if (!canWrite) __lc.descriptionEditing = false;
          const readOnly = !canWrite || !__lc.descriptionEditing;
          __lc.singleEditor?.setReadOnly(readOnly);
          __lc.pagesEditor?.setReadOnly(readOnly);
          if (__lc.els.descAddPage) __lc.els.descAddPage.hidden = readOnly;
          const button = __lc.els.descEditToggle;
          if (!button) return;
          button.hidden = !canWrite;
          const label = __ctx.tr(readOnly ? 'Bearbeiten' : 'Sperren');
          button.innerHTML = `${__ctx.iconSvg(readOnly ? 'pencil-line' : 'lock')}${label}`;
          button.setAttribute('aria-label', label);
          button.title = label;
        }

        function toggleDescriptionEditMode() {
          const project = __ctx.projectById(__ctx.openId);
          const canWrite = !!(project?.capabilities?.updateDescription && project?.capabilities?.writePages);
          if (!canWrite) return;
          __lc.descriptionEditing = !__lc.descriptionEditing;
          syncDescriptionEditMode(canWrite);
        }

        function hasDescriptionContent(html) {
          if (__ctx.plainText(html || '').trim()) return true;
          const template = document.createElement('template');
          template.innerHTML = String(html || '');
          return !!template.content.querySelector('img');
        }

  
    
        function updateDescSizeClass() {
          if (!__lc.els.descCard || __lc.els.descCard.classList.contains('collapsed')) {
            __lc.els.descCard?.classList.remove('is-long');
            return;
          }
          const sc = __lc.q('.project-scroll');
          const host = __lc.q('[data-testid="project-description"]');
          if (!sc || !host) return;
          const editorEl = host.querySelector('.pages-editor .editor') || host.querySelector('.editor');
          if (!editorEl) return;
          const headH = __lc.els.descCard.querySelector('.project-desc-head')?.offsetHeight || 0;
          const titleEl = host.querySelector('.pages-title');
          const toolbarEl = host.querySelector('.pages-editor .toolbar') || host.querySelector('.toolbar');
          const contentH = (titleEl?.offsetHeight || 0) + (toolbarEl?.offsetHeight || 0) + editorEl.scrollHeight;
          const natural = headH + contentH + 2;
          __lc.els.descCard.classList.toggle('is-long', natural > sc.clientHeight * 0.5);
        }
  
  
    
        async function onDescAddPageClick(e) {
          e.stopPropagation();
          const btn = e.currentTarget;
          const p = __ctx.projectById(__ctx.openId);
          if (!p?.capabilities?.writePages || !__lc.descriptionEditing || __lc.descMode !== 'single') return;
          btn.disabled = true;
          try {
            const page = await __ctx.api.createProjectPage(p.id, { title: __ctx.tr('Neue Seite'), content: '' });
            const cur = __ctx.projectById(__ctx.openId);
            if (!cur) return;
            cur.pages = [...(cur.pages || []), page];
            __lc.mountDescription(cur);
            __ctx.sync(cur);
            requestAnimationFrame(() => __lc.pagesEditor?.focusTitle());
          } catch (err) {
            console.error('[createProjectPage]', err);
          } finally {
            btn.disabled = false;
          }
        }
  
  
    
        function mountDescription(project) {
          const host = __lc.q('[data-testid="project-description"]');
          const pages = project.pages || [];
          const mode = pages.length ? 'pages' : 'single';
          const canWrite = project.capabilities?.updateDescription && project.capabilities?.writePages;
          if (__lc.els.descEditToggle && !__lc.editModeToggleBound) {
            __lc.els.descEditToggle.addEventListener('click', toggleDescriptionEditMode);
            __lc.editModeToggleBound = true;
          }
          if (mode === __lc.descMode) {
            syncDescriptionEditMode(canWrite);
            if (mode === 'pages' && __lc.pagesEditor) __lc.pagesEditor.setPages(pages);
            return;
          }
          __lc.descMode = mode;
          __ctx.flushDescription();
          __lc.descriptionSearchCleanup?.();
          __lc.descriptionSearchCleanup = null;
          __lc.outline?.();
          __lc.outline = null;
          if (mode === 'single') __lc.pagesEditor?.dispose?.();
          else __lc.singleEditor = null;
          host.innerHTML = '';
          __lc.els.descAddPage = null;
          if (mode === 'single') {
            __lc.pagesEditor = null;
            host.innerHTML = `<div class="project-description-shell">
              <div class="project-description-outline-host"></div>
              <div class="project-description-editor-host"></div>
            </div>`;
            const editor = __ctx.buildEditor(
              host.querySelector('.project-description-editor-host'),
              () => __ctx.projectById(__ctx.openId)?.description || '',
              (html) => {
                const p = __ctx.projectById(__ctx.openId);
                if (!p || !__lc.descriptionEditing) return;
                p.description = html;
                __lc.els.descPreview.textContent = __ctx.plainText(html).slice(0, 150) || __ctx.tr('Keine Beschreibung');
                __lc.updateDescSizeClass();
                __ctx.scheduleDescription(p.id, html);
              },
              {
                getProjectId: () => __ctx.openId,
                getLinkContext: () => ({ sourceType: 'project', sourceId: __ctx.openId, projectId: __ctx.openId, data: __ctx.getData() }),
                onInternalLink: navigateInternal,
                readOnly: !(canWrite && __lc.descriptionEditing),
                keepToolbarReadOnly: true,
              },
            );
            __lc.singleEditor = editor;
            __lc.descriptionSearchCleanup = mountProjectDescriptionSearch({
              toolbar: host.querySelector('.toolbar'), api: __ctx.api, getProjectId: () => __ctx.openId,
              types: ['project', 'project_page'], selectResult: () => editor.element.focus(), tr: __ctx.tr, iconSvg: __ctx.iconSvg,
              initialQuery: __lc.descriptionSearchQuery || '',
              onQueryChange: (query) => { __lc.descriptionSearchQuery = query; },
            });
            __lc.outline = mountProjectDescriptionOutline({
              editor: editor.element,
              host: host.querySelector('.project-description-outline-host'),
              layoutHost: host.querySelector('.project-description-shell'),
              tr: __ctx.tr,
            });
            if (canWrite) {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'project-desc-add-page';
              btn.dataset.testid = 'project-page-add';
              btn.title = __ctx.tr('Beschreibung in Seiten aufteilen');
              btn.innerHTML = `${__ctx.iconSvg('file-text', 'icon-accent button-icon')} ${__ctx.tr('Seite')}`;
              btn.hidden = !__lc.descriptionEditing;
              btn.onclick = __lc.onDescAddPageClick;
              const toolbar = host.querySelector('.toolbar');
              if (toolbar) toolbar.appendChild(btn);
              __lc.els.descAddPage = btn;
            }
          } else {
            const editorProjectId = project.id;
            let editorInstance;
            const editorIsCurrent = () => __ctx.openId === editorProjectId && host.isConnected && __lc.pagesEditor === editorInstance;
            __ctx.descCollapsed = false;
            __lc.els.descCard.classList.remove('collapsed');
            __lc.els.descToggle.setAttribute('aria-expanded', 'true');
            __lc.pagesEditor = __ctx.createPagesEditor({
              host,
              pages,
              readOnly: !(canWrite && __lc.descriptionEditing),
              keepToolbarReadOnly: true,
              getProjectId: () => __ctx.openId,
              getLinkContext: (pageId) => ({ sourceType: 'project_page', sourceId: pageId, projectId: __ctx.openId, data: __ctx.getData() }),
              onInternalLink: navigateInternal,
              onCreate: async () => {
                const page = await __ctx.api.createProjectPage(__ctx.openId, { title: __ctx.tr('Neue Seite'), content: '' });
                const p = __ctx.projectById(__ctx.openId);
                if (p) p.pages = [...(p.pages || []), page];
                return page;
              },
              onSave: (id, patch) => __ctx.api.updateProjectPage(id, patch),
              onReload: (id) => __ctx.api.getProjectPage(id),
              onReorder: async (ids) => {
                const result = await __ctx.api.reorderProjectPages(editorProjectId, ids);
                return result.pages;
              },
              onReadOrder: async () => editorIsCurrent() ? (await __ctx.api.listProjectPages(editorProjectId)).pages : null,
              onDelete: async (page) => {
                const p = __ctx.projectById(__ctx.openId);
                if (!p) return false;
                const remaining = (p.pages || []).filter((x) => x.id !== page.id);
                const last = remaining.length === 0;
                const name = page.title || __ctx.tr('Ohne Titel');
                const msg = last
                  ? __ctx.tr('Seite „{name}“ löschen? Es ist die letzte Seite – danach erscheint wieder die Beschreibung als Einzeltext.', { name })
                  : __ctx.tr('Seite „{name}“ löschen?', { name });
                return new Promise((resolve) => {
                  __ctx.askConfirm(msg, async () => {
                    try {
                      await __ctx.api.deleteProjectPage(page.id);
                      const cur = __ctx.projectById(__ctx.openId);
                      if (cur) cur.pages = remaining;
                      if (!remaining.length) {
                        const target = cur || p;
                        __lc.mountDescription(target);
                        __ctx.sync(target);
                      } else if (__lc.pagesEditor) {
                        __lc.pagesEditor.setPages(remaining);
                        if (cur) __ctx.sync(cur);
                      }
                      resolve(true);
                    } catch (err) {
                      console.error('[deleteProjectPage]', err);
                      resolve(false);
                    }
                  }, __ctx.tr('Löschen'));
                });
              },
              onLocalChange: (pagesNow) => {
                if (!editorIsCurrent()) return;
                const p = __ctx.projectById(editorProjectId);
                if (p) p.pages = pagesNow;
                __lc.updateDescSizeClass();
              },
            });
            editorInstance = __lc.pagesEditor;
            __lc.descriptionSearchCleanup = mountProjectDescriptionSearch({
              toolbar: host.querySelector('.pages-editor .toolbar'), api: __ctx.api, getProjectId: () => __ctx.openId,
              types: ['project', 'project_page'], selectResult: (match) => {
                if (match.type === 'project_page') __lc.pagesEditor?.select(match.id);
                else __lc.pagesEditor?.getEditorElement()?.focus();
              },
              tr: __ctx.tr, iconSvg: __ctx.iconSvg, initialQuery: __lc.descriptionSearchQuery || '',
              onQueryChange: (query) => { __lc.descriptionSearchQuery = query; },
            });
            __lc.outline = mountProjectDescriptionOutline({
              editor: __lc.pagesEditor.getEditorElement(),
              host: __lc.pagesEditor.getRailElement(),
              layoutHost: __lc.pagesEditor.getRailElement(),
              tr: __ctx.tr,
            });
          }
          syncDescriptionEditMode(canWrite);
          __lc.updateDescSizeClass();
        }

  return { hasDescriptionContent, updateDescSizeClass, onDescAddPageClick, mountDescription };
}
