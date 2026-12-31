'use strict';

/**
 * Installs opt-in logging for native page drag attempts.
 *
 * @param {object} __ctx mounted page editor context
 * @returns {void}
 */
export function installPageDragDiagnostics(__ctx) {
  const DRAG_ATTEMPTS_PER_LOG = 10;
  let enabled = new URLSearchParams(location.search).get('debugPageDrag') === '1';
  try { enabled ||= localStorage.getItem('mytodos.debugPageDrag') === '1'; } catch {}
  if (!enabled) return;
  let consoleEnabled = new URLSearchParams(location.search).get('debugPageDragConsole') === '1';
  try { consoleEnabled ||= localStorage.getItem('mytodos.debugPageDragConsole') === '1'; } catch {}

  const entries = [];
  let completedAttempts = 0;
  let exportTimer = null;
  let pointerAttempt = null;
  let pointerEndController = null;
  let nativeDragActive = false;
  let nativeDragIdleLogged = false;
  let mouseUpFallback = null;
  let dragActivityTimer = null;
  let documentDragOverHandler = null;
  let documentDropHandler = null;
  let documentDragEndHandler = null;
  let documentDragLeaveHandler = null;
  let documentKeyDownHandler = null;
  function describeTarget(target) {
    const row = target?.closest?.('.page-tab-row');
    return {
      tag: target?.tagName || null,
      id: target?.id || null,
      className: typeof target?.className === 'string' ? target.className : '',
      pageId: row?.dataset.pageId || null,
      withinPageList: !!target && __ctx.listEl.contains(target),
    };
  }
  function describeNativeEvent(event) {
    const pointTarget = document.elementFromPoint(event.clientX, event.clientY);
    return {
      sourceId: __ctx.nativeDragPageId,
      clientX: event.clientX,
      clientY: event.clientY,
      eventTimestampMs: event.timeStamp,
      isTrusted: event.isTrusted,
      effectAtCapture: event.dataTransfer?.dropEffect || null,
      effectAllowed: event.dataTransfer?.effectAllowed || null,
      target: describeTarget(event.target),
      elementAtPoint: describeTarget(pointTarget),
    };
  }
  function describeEnvironment() {
    const userAgentData = navigator.userAgentData;
    return {
      userAgent: navigator.userAgent,
      platform: userAgentData?.platform || navigator.platform || null,
      mobile: userAgentData?.mobile ?? null,
      brands: userAgentData?.brands || null,
    };
  }
  function stopDocumentDragLogging() {
    if (documentDragOverHandler) document.removeEventListener('dragover', documentDragOverHandler, true);
    if (documentDropHandler) document.removeEventListener('drop', documentDropHandler, true);
    if (documentDragEndHandler) document.removeEventListener('dragend', documentDragEndHandler, true);
    if (documentDragLeaveHandler) document.removeEventListener('dragleave', documentDragLeaveHandler, true);
    if (documentKeyDownHandler) document.removeEventListener('keydown', documentKeyDownHandler, true);
    documentDragOverHandler = null;
    documentDropHandler = null;
    documentDragEndHandler = null;
    documentDragLeaveHandler = null;
    documentKeyDownHandler = null;
  }
  function stopNativeDragTracking() {
    nativeDragActive = false;
    clearTimeout(dragActivityTimer);
    stopDocumentDragLogging();
    if (mouseUpFallback) document.removeEventListener('mouseup', mouseUpFallback, true);
    mouseUpFallback = null;
  }
  function watchNativeDragActivity() {
    clearTimeout(dragActivityTimer);
    if (!nativeDragActive || nativeDragIdleLogged) return;
    dragActivityTimer = setTimeout(() => {
      if (!nativeDragActive) return;
      nativeDragIdleLogged = true;
      dragActivityTimer = null;
      __ctx.logPageDragDiagnostic?.('native-drag-idle', {
        sourceId: __ctx.nativeDragPageId,
        dropEventReceived: !!__ctx.nativeDragDropObserved,
        dropAccepted: !!__ctx.nativeDragDropAccepted,
        reason: 'no-dragover-for-15s',
        trackingContinues: true,
      });
    }, 15000);
  }
  function scheduleExport() {
    if (completedAttempts < DRAG_ATTEMPTS_PER_LOG) return;
    clearTimeout(exportTimer);
    exportTimer = setTimeout(() => {
      if (nativeDragActive || __ctx.reorderPending) return scheduleExport();
      const blob = new Blob([JSON.stringify({ environment: describeEnvironment(), entries }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `project-page-drag-${Date.now()}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      entries.length = 0;
      completedAttempts = 0;
    }, 1200);
  }
  __ctx.logPageDragDiagnostic = (event, details = {}) => {
    const entry = { at: new Date().toISOString(), event, ...details };
    entries.push(entry);
    if (consoleEnabled) console.info('[page-drag-debug]', entry);
    scheduleExport();
  };
  __ctx.completePageDragDiagnosticAttempt = () => {
    completedAttempts += 1;
    scheduleExport();
  };
  __ctx.trackPageDragPointerDown = (event, row) => {
    if (!row) return;
    pointerEndController?.abort();
    pointerAttempt = {
      pageId: row.dataset.pageId,
      row,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      draggable: row.draggable,
      orderPending: !!__ctx.reorderPending,
      collectionPending: !!__ctx.collectionMutationPending,
      nativeStarted: false,
      counted: false,
    };
    pointerEndController = new AbortController();
    const finishPointerAttempt = (endEvent) => {
      const attempt = pointerAttempt;
      if (!attempt || attempt.pointerId !== endEvent.pointerId) return;
      const distance = Math.hypot(endEvent.clientX - attempt.x, endEvent.clientY - attempt.y);
      if (distance >= 8 || attempt.nativeStarted || endEvent.type === 'pointercancel') {
        if (!attempt.counted) {
          __ctx.logPageDragDiagnostic?.(endEvent.type === 'pointercancel' ? 'pointer-cancel' : 'pointer-release', {
            sourceId: attempt.pageId,
            movement: Math.round(distance),
            sourceConnected: attempt.row.isConnected,
            draggableAtStart: attempt.draggable,
            orderPendingAtStart: attempt.orderPending,
            collectionPendingAtStart: attempt.collectionPending,
            nativeDragStarted: attempt.nativeStarted,
          });
          attempt.counted = true;
          __ctx.completePageDragDiagnosticAttempt?.();
        }
        if (!attempt.nativeStarted) {
          pointerAttempt = null;
          pointerEndController?.abort();
          pointerEndController = null;
        }
      } else {
        pointerAttempt = null;
        pointerEndController?.abort();
        pointerEndController = null;
      }
    };
    const options = { once: true, signal: pointerEndController.signal };
    document.addEventListener('pointerup', finishPointerAttempt, options);
    document.addEventListener('pointercancel', finishPointerAttempt, options);
  };
  __ctx.markPageDragPointerStarted = (pageId) => {
    if (pointerAttempt?.pageId === pageId) pointerAttempt.nativeStarted = true;
  };
  __ctx.markPageDragNativeStarted = () => {
    stopNativeDragTracking();
    nativeDragActive = true;
    nativeDragIdleLogged = false;
    watchNativeDragActivity();
    documentDragOverHandler = (event) => {
      if (!nativeDragActive) return;
      watchNativeDragActivity();
      const target = event.target;
      const row = target?.closest?.('.page-tab-row');
      const details = {
        sourceId: __ctx.nativeDragPageId,
        targetId: row?.dataset.pageId || null,
        targetTag: target?.tagName || null,
        targetClass: typeof target?.className === 'string' ? target.className : '',
        withinPageList: !!target && __ctx.listEl.contains(target),
        clientX: event.clientX,
        clientY: event.clientY,
        effectAtCapture: event.dataTransfer?.dropEffect || null,
      };
      setTimeout(() => {
        __ctx.logPageDragDiagnostic?.('document-dragover-target', {
          ...details,
          defaultPreventedAfterDispatch: event.defaultPrevented,
        });
      }, 0);
    };
    documentDropHandler = (event) => {
      const target = event.target;
      const row = target?.closest?.('.page-tab-row');
      const details = {
        sourceId: event.dataTransfer?.getData('text/plain') || null,
        expectedSourceId: __ctx.nativeDragPageId,
        targetId: row?.dataset.pageId || null,
        targetTag: target?.tagName || null,
        targetClass: typeof target?.className === 'string' ? target.className : '',
        withinPageList: !!target && __ctx.listEl.contains(target),
        clientX: event.clientX,
        clientY: event.clientY,
        transferTypes: event.dataTransfer ? [...event.dataTransfer.types] : [],
        effectAtCapture: event.dataTransfer?.dropEffect || null,
      };
      setTimeout(() => {
        __ctx.logPageDragDiagnostic?.('document-drop-target', {
          ...details,
          defaultPreventedAfterDispatch: event.defaultPrevented,
        });
      }, 0);
    };
    documentDragEndHandler = (event) => {
      if (!nativeDragActive) return;
      __ctx.logPageDragDiagnostic?.('document-dragend-capture', describeNativeEvent(event));
      stopNativeDragTracking();
    };
    documentDragLeaveHandler = (event) => {
      if (!nativeDragActive) return;
      const details = describeNativeEvent(event);
      const relatedTarget = describeTarget(event.relatedTarget);
      if (!details.target.withinPageList && !relatedTarget.withinPageList) return;
      __ctx.logPageDragDiagnostic?.('document-dragleave', { ...details, relatedTarget });
    };
    documentKeyDownHandler = (event) => {
      if (!nativeDragActive || event.key !== 'Escape') return;
      __ctx.logPageDragDiagnostic?.('document-escape-key', {
        sourceId: __ctx.nativeDragPageId,
        key: event.key,
        eventTimestampMs: event.timeStamp,
        isTrusted: event.isTrusted,
        target: describeTarget(event.target),
      });
    };
    document.addEventListener('dragover', documentDragOverHandler, true);
    document.addEventListener('drop', documentDropHandler, true);
    document.addEventListener('dragend', documentDragEndHandler, true);
    document.addEventListener('dragleave', documentDragLeaveHandler, true);
    document.addEventListener('keydown', documentKeyDownHandler, true);
    mouseUpFallback = (event) => {
      __ctx.logPageDragDiagnostic?.('document-mouseup', describeNativeEvent(event));
      document.removeEventListener('mouseup', mouseUpFallback, true);
      mouseUpFallback = null;
    };
    document.addEventListener('mouseup', mouseUpFallback, true);
  };
  __ctx.notePageDragNativeActivity = () => {
    if (nativeDragActive) watchNativeDragActivity();
  };
  __ctx.markPageDragNativeEnded = () => {
    stopNativeDragTracking();
  };
  __ctx.markPageDragDiagnosticCounted = () => {
    const alreadyCounted = pointerAttempt?.counted;
    pointerAttempt = null;
    pointerEndController?.abort();
    pointerEndController = null;
    if (alreadyCounted) return;
    __ctx.completePageDragDiagnosticAttempt?.();
  };
  __ctx.disposePageDragDiagnostics = () => {
    const sourceId = __ctx.nativeDragPageId;
    const wasActive = nativeDragActive;
    stopNativeDragTracking();
    pointerEndController?.abort();
    pointerEndController = null;
    pointerAttempt = null;
    if (wasActive) {
      __ctx.logPageDragDiagnostic?.('native-drag-disposed-before-end', { sourceId });
    }
  };
}
