'use strict';

/** Factory module createDayView; decomposed implementation lives in ./day. */

import { api } from '../core/api.js';
import { $, i18n, tr, localDateStr, todayStr, fmtHours, fmtTime, prioClass, uid } from '../core/format.js';
import { iconSvg } from '../core/icons.js';
import { buildEditor } from '../components/rich-editor.js';
import { consumeSuppressClick } from '../components/drag-state.js';
import { collapsedDayCards } from '../core/state.js';
import { startCommentEdit } from '../components/comment-edit.js';
import { dueBadge } from '../components/due-badge.js';
import { selectToday } from '../core/today.js';
import { calendarModeToggleHtml, bindCalendarModeToggle } from '../components/calendar-mode.js';
import { installDayViewRenderer } from './day/day-view-renderer.js';
import { initializeDayViewState } from './day/day-view-initial-state.js';
import { byPriority } from './day/helpers.js';

/** Factory createDayView (decomposed into ./day). */
export function createDayView({
  getData, setView, render, LISTS, dayTasks, dayHours, getHours, toggleWorkDay,
  addComment, getTask, openTask, subBadge, projectBadge, openProject, queueMutation, cancelMutation,
  afterTaskCreated, makeDraggable,
}) {
  const __ctx = {
    getData,
    setView,
    render,
    LISTS,
    dayTasks,
    dayHours,
    getHours,
    toggleWorkDay,
    addComment,
    getTask,
    openTask,
    subBadge,
    projectBadge,
    openProject,
    queueMutation,
    cancelMutation,
    afterTaskCreated,
    makeDraggable,
    todayStr,
    selectToday,
    localDateStr,
    tr,
    i18n,
    calendarModeToggleHtml,
    iconSvg,
    collapsedDayCards,
    $,
    fmtTime,
    startCommentEdit,
    api,
    dueBadge,
    fmtHours,
    consumeSuppressClick,
    uid,
    byPriority,
    prioClass,
    bindCalendarModeToggle,
    buildEditor,
  };
  Object.assign(__ctx, installDayViewRenderer(__ctx));
  initializeDayViewState(__ctx);





  return __ctx.renderDay;
}
