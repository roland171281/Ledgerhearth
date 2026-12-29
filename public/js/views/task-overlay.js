'use strict';

/** Factory module createTaskOverlay; decomposed implementation lives in ./task-overlay. */

import { api } from '../core/api.js';
import { iconSvg } from '../core/icons.js';
import { $, i18n, tr, fmtDate, fmtDateShort, fmtTime, fmtHours, localDateStr, todayStr, uid } from '../core/format.js';
import { dueDateInfo, parseDueDate } from '../core/due-date.js';
import { buildTextDiffEl } from '../core/history-diff.js';
import { buildEditor } from '../components/rich-editor.js';
import { askConfirm } from '../components/modals.js';
import { startCommentEdit } from '../components/comment-edit.js';
import { consumeSuppressClick, setSuppressNextClick } from '../components/drag-state.js';
import { createFieldSelect } from '../components/field-select.js';
import { installTaskOverlayLifecycle } from './task-overlay/task-overlay-lifecycle.js';
import { installTaskOverlayBuilder } from './task-overlay/task-overlay-builder.js';
import { installTaskSubtaskReordering } from './task-overlay/task-subtask-reordering.js';
import { installTaskOverlaySync } from './task-overlay/task-overlay-sync.js';
import { installTaskContentAndComments } from './task-overlay/task-content-and-comments.js';
import { installTaskHistoryView } from './task-overlay/task-history-view.js';
import { installTaskTrashModal } from './task-overlay/task-trash-modal.js';
import { initializeTaskOverlayState } from './task-overlay/task-overlay-initial-state.js';
import { registerOverlayFactory } from '../core/overlay-stack.js';

/** Factory createTaskOverlay (decomposed into ./task-overlay). */
export function createTaskOverlay(deps) {
  const {
    getData, LISTS, allTagCounts, tagEditor, getTask, isEmptyTask,
    afterTaskCreated, queueMutation, cancelMutation, flushMutations,
    patchTaskRemote, deleteTaskRemote, promoteDraft, discardDraft,
    render, loadAllData, addComment, reopenTask, completeTask,
  } = deps;
  const __ctx = {
    getData,
    LISTS,
    allTagCounts,
    tagEditor,
    getTask,
    isEmptyTask,
    afterTaskCreated,
    queueMutation,
    cancelMutation,
    flushMutations,
    patchTaskRemote,
    deleteTaskRemote,
    promoteDraft,
    discardDraft,
    render,
    loadAllData,
    addComment,
    reopenTask,
    completeTask,
    api,
    iconSvg,
    $,
    i18n,
    tr,
    fmtDate,
    fmtDateShort,
    fmtTime,
    fmtHours,
    localDateStr,
    todayStr,
    uid,
    dueDateInfo,
    parseDueDate,
    buildTextDiffEl,
    buildEditor,
    askConfirm,
    startCommentEdit,
    consumeSuppressClick,
    setSuppressNextClick,
    createFieldSelect,
  };
  const installers = [
    installTaskOverlayLifecycle,
    installTaskOverlayBuilder,
    installTaskSubtaskReordering,
    installTaskOverlaySync,
    installTaskContentAndComments,
    installTaskHistoryView,
    installTaskTrashModal,
  ];
  for (const install of installers) Object.assign(__ctx, install(__ctx));
  initializeTaskOverlayState(__ctx);

  function getOverlay() { return __ctx.overlay; }
  function setOverlay(next) { __ctx.overlay = next; }

  function addSubtaskToCurrent() {
    if (!__ctx.overlay) return false;
    const t = __ctx.getTask(__ctx.overlay.id);
    if (!t) return false;
    __ctx.addSubtask(t);
    return true;
  }

  const overlayApi = {
    openTask: __ctx.openTask,
    closeOverlay: __ctx.closeOverlay,
    renderOverlay: __ctx.renderOverlay,
    getOverlay,
    setOverlay,
    openTrashModal: __ctx.openTrashModal,
    addSubtaskToCurrent,
    getRoot: () => __ctx.overlayDom?.root || null,
    isOpen: () => !!__ctx.overlay,
    flush: () => __ctx.flushMutations(),
  };
  registerOverlayFactory('task', (overrides = {}) => createTaskOverlay({ ...deps, ...overrides }), overlayApi);
  return overlayApi;
}
