'use strict';

/** Project overlay comments, history, backlinks, and section tabs. */
import { createBacklinksPanel } from '../../components/backlinks-panel.js';
import { installOverlaySectionTabs } from '../../components/overlay-section-tabs.js';

/** Installs project comments, history, backlinks, and section tabs. */
export function initializeProjectOverlayPanels(__ctx, __lc) {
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
