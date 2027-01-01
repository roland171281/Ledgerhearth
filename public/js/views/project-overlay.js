'use strict';

/**
 * Project overlay factory with task, description/pages, comments, history and sharing modules.
 */

import { api } from '../core/api.js';
import { iconSvg } from '../core/icons.js';
import { tr, $, fmtTime, fmtDateShort, fmtHours, i18n, todayStr, prioClass } from '../core/format.js';
import { askConfirm } from '../components/modals.js';
import { buildEditor } from '../components/rich-editor.js';
import { createPagesEditor } from '../components/pages-editor.js';
import { sortTasks } from '../core/sort.js';
import { startCommentEdit } from '../components/comment-edit.js';
import { buildTextDiffEl } from '../core/history-diff.js';
import { dueBadge } from '../components/due-badge.js';
import { installProjectOverlaySession } from './project-overlay/project-overlay-session.js';
import { installProjectOverlayMembers } from './project-overlay/project-overlay-members.js';
import { installProjectTaskComments } from './project-overlay/project-task-comments.js';
import { installProjectOverlayTaskList } from './project-overlay/project-overlay-task-list.js';
import { installProjectOverlayJournal } from './project-overlay/project-overlay-journal.js';
import { installProjectSharingDialog } from './project-overlay/project-sharing-dialog.js';
import { installProjectOverlayViewSync } from './project-overlay/project-overlay-view-sync.js';
import { installProjectOverlayBuilder } from './project-overlay/project-overlay-builder.js';
import { installProjectOverlayRenderer } from './project-overlay/project-overlay-renderer.js';
import { initializeProjectOverlayState } from './project-overlay/project-overlay-initial-state.js';
import { registerOverlayFactory } from '../core/overlay-stack.js';

/**
 * Project overlay: opens exactly like the task overlay (full-window card).
 * The backdrop has 20px padding (tasks: 40px), so a task opened from here
 * sits 20px inset on every side inside the project window; closing it
 * returns to this still-open project window.
 * Top: title/status/actions, then the rich-text description (like a task
 * note, images included), then the project's tasks grouped by GTD list.
 */
/** Factory createProjectOverlay (decomposed into ./project-overlay). */
export function createProjectOverlay(deps) {
  const {
    getData, getView, setView, render, LISTS, taskRow, addTask, patchTaskRemote,
    projectById, projectCounts, loadAllData, openTask, subBadge, addComment, completeTask, reopenTask,
    openContentSearch,
  } = deps;
  const __ctx = {
    getData,
    getView,
    setView,
    render,
    LISTS,
    taskRow,
    addTask,
    patchTaskRemote,
    projectById,
    projectCounts,
    loadAllData,
    openTask,
    subBadge,
    addComment,
    completeTask,
    reopenTask,
    openContentSearch,
    api,
    iconSvg,
    tr,
    fmtTime,
    i18n,
    todayStr,
    prioClass,
    askConfirm,
    buildEditor,
    createPagesEditor,
    sortTasks,
    startCommentEdit,
    buildTextDiffEl,
    dueBadge,
  };
  for (const install of [installProjectOverlaySession, installProjectOverlayMembers, installProjectTaskComments, installProjectOverlayTaskList, installProjectOverlayJournal, installProjectSharingDialog, installProjectOverlayViewSync, installProjectOverlayBuilder, installProjectOverlayRenderer]) Object.assign(__ctx, install(__ctx));
  initializeProjectOverlayState(__ctx);


  const overlayApi = {
    open: __ctx.open,
    close: __ctx.close,
    isOpen: __ctx.isOpen,
    getOpenId: __ctx.getOpenId,
    renderProjectOverlay: __ctx.renderProjectOverlay,
    getRoot: () => __ctx.dom?.root || null,
    restoreMaximizedCard: () => __ctx.dom?.restoreMaximizedCard?.() || false,
    flush: () => Promise.all([__ctx.flushDescription(), __ctx.dom?.flushPages?.()]),
    selectPage: (pageId) => __ctx.dom?.selectPage?.(pageId),
  };
  registerOverlayFactory('project', (overrides = {}) => createProjectOverlay({ ...deps, ...overrides }), overlayApi);
  return overlayApi;
}
