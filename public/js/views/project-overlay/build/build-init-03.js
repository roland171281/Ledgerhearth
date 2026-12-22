'use strict';

/**
 * build nested init statements (build-init-03).
 */

import { createBacklinksPanel } from '../../../components/backlinks-panel.js';
import { installOverlaySectionTabs } from '../../../components/overlay-section-tabs.js';

/** Runs extracted nested initialization statements. */
export function runBuildInit03(__ctx, __lc) {
  
        __lc.positionExistingPanel = () => {
          if (__lc.existingPanel.style.display === 'none') return;
          const rect = __lc.existingToggle.getBoundingClientRect();
          const margin = 10;
          const gap = 6;
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const width = Math.min(360, Math.max(0, vw - margin * 2));
          __lc.existingPanel.style.width = `${width}px`;
          __lc.existingPanel.style.left = `${Math.min(Math.max(margin, rect.right - width), vw - margin - width)}px`;
          __lc.existingPanel.style.maxHeight = 'none';
          const naturalHeight = Math.ceil(__lc.existingPanel.getBoundingClientRect().height);
          const spaceBelow = vh - rect.bottom - gap - margin;
          const spaceAbove = rect.top - gap - margin;
          const maxViewportHeight = vh - margin * 2;
          const fitsViewport = naturalHeight <= maxViewportHeight;
          let openAbove = false;
          if (naturalHeight <= spaceBelow) openAbove = false;
          else if (naturalHeight <= spaceAbove) openAbove = true;
          else openAbove = spaceAbove > spaceBelow;
          if (fitsViewport) {
            const preferredTop = openAbove ? rect.top - gap - naturalHeight : rect.bottom + gap;
            const top = Math.min(Math.max(margin, preferredTop), vh - margin - naturalHeight);
            __lc.existingPanel.style.top = `${top}px`;
            __lc.existingPanel.style.bottom = 'auto';
            __lc.existingPanel.style.maxHeight = `${naturalHeight}px`;
          } else {
            const available = Math.max(80, openAbove ? spaceAbove : spaceBelow);
            __lc.existingPanel.style.maxHeight = `${Math.min(naturalHeight, available, maxViewportHeight)}px`;
            if (openAbove) {
              __lc.existingPanel.style.top = 'auto';
              __lc.existingPanel.style.bottom = `${vh - rect.top + gap}px`;
            } else {
              __lc.existingPanel.style.top = `${rect.bottom + gap}px`;
              __lc.existingPanel.style.bottom = 'auto';
            }
          }
          __lc.existingPanel.dataset.openAbove = openAbove ? '1' : '0';
        };
  
  
        __lc.hideExistingPanel = () => {
          __lc.existingPanel.style.display = 'none';
          __lc.detachPickerListeners();
        };
  
  
        __lc.showExistingPanel = () => {
          __lc.existingPanel.style.display = '';
          __lc.existingSearch.value = '';
          __lc.renderExistingGroups('');
          __lc.positionExistingPanel();
          __lc.existingSearch.focus({ preventScroll: true });
          requestAnimationFrame(__lc.positionExistingPanel);
          __lc.detachPickerListeners();
          const ac = new AbortController();
          __lc.pickerListeners = ac;
          window.addEventListener('resize', __lc.positionExistingPanel, { signal: ac.signal });
          document.addEventListener('scroll', (e) => {
            if (e.target !== __lc.existingPanel && !(e.target instanceof Node && __lc.existingPanel.contains(e.target))) {
              __lc.positionExistingPanel();
            }
          }, { capture: true, passive: true, signal: ac.signal });
          document.addEventListener('pointerdown', (e) => {
            if (!__lc.existingPanel.contains(e.target) && !__lc.existingToggle.contains(e.target)) __lc.hideExistingPanel();
          }, { capture: true, signal: ac.signal });
          document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              __lc.hideExistingPanel();
              __lc.existingToggle.focus();
            }
          }, { capture: true, signal: ac.signal });
        };
  
  
        __lc.existingToggle.onclick = () => {
          if (__lc.existingPanel.style.display === 'none') __lc.showExistingPanel();
          else __lc.hideExistingPanel();
        };
  
  
        __lc.existingSearch.oninput = () => {
          __lc.renderExistingGroups(__lc.existingSearch.value);
          __lc.positionExistingPanel();
        };
  
  
    
        __ctx.buildProjectComments(__lc.els.comments, __lc.project.id);
  
  
        __ctx.buildProjectHistory(__lc.els.history, __lc.project.id);

        __lc.backlinks = createBacklinksPanel({
          host: __lc.els.backlinks,
          getTarget: () => {
            const pageId = __lc.pagesEditor?.getActiveId?.();
            return pageId
              ? { type: 'project_page', id: pageId }
              : { type: 'project', id: __lc.project.id };
          },
        });
        installOverlaySectionTabs(__lc.root.querySelector('.overlay-sections'));
  
}
