# Intermittent native page drag-and-drop failures

Status: IN PROGRESS

## Goal

Find and fix the intermittent native drag-and-drop failure where the browser
ends a trusted drag session without delivering a `drop` event to the page.
Keep reorder operations reliable without turning an explicit cancel or a drop
outside the list into a reorder.

## Scope

- Diagnose the native event sequence and distinguish browser/platform behavior,
  leaving the browser window, target changes and application timing.
- Preserve the current before/after ordering behavior, active item, drafts,
  authorization and keyboard reorder behavior.
- Keep drag diagnostics opt-in and batch around ten completed attempts without
  splitting an in-flight drag across log files.
- Keep diagnostic output isolated from normal application logs: write structured
  event batches to the dedicated download by default, and show per-event
  console output only behind a separate explicit debug flag.
- Do not use a `dragend` synthetic-drop fallback based only on a recent
  `dragover`, `elementFromPoint` or `dropEffect`; the captured failures show
  those signals can appear without an application `drop` event.
- Treat `setDragImage()` as an experiment only. Do not assume it prevents an
  operating-system or compositor drag cancellation.

## Findings so far

- The page list uses native HTML drag-and-drop. Its `dragover` and `drop`
  handlers both resolve nested targets with `closest('.page-tab-row')`.
  Successful drops on `.page-tab-title` spans show that a simple child-target
  bubbling failure is unlikely. The application has no `dragleave` handler
  that clears the drop marker.
- A controlled diagnostic reproduced a separate interruption: a collection
  refresh during a held drag replaced the source row, after which release
  produced no `drop` or `dragend`. The current failed user traces did not show a
  deferred render or pending reorder, so this does not explain those attempts.
- Four enhanced log batches recorded 54 drag attempts: 41 accepted drops and
  13 attempts with a trusted `dragend` but no delivered `drop` event. The
  newest batch had 11 attempts, 7 accepted drops and 4 failures.
- Ten is currently an export threshold, not a hard batch cap: delaying export
  until an active drag ends allowed batches of 11 and 16 attempts.
- The current opt-in diagnostic writes every event to the browser console with
  `console.info('[page-drag-debug]', entry)`. Collection is opt-in, but console
  output is not separately configurable yet, so an enabled diagnostic can
  clutter the ordinary console while collecting a batch.
- All enhanced batches report Chrome/Chromium 159 on Linux. They do not identify
  Wayland versus X11 or establish a Chromium defect.
- The user reports that Firefox reorders reliably on the same machine. This is
  strong comparative evidence for a Chromium-specific or Chromium/platform
  interaction, but it has not yet been measured as a controlled same-gesture
  comparison and does not by itself identify Chromium versus the compositor.
- In all 13 failed attempts, `elementFromPoint` at `dragend` resolved to a page
  row, button or title span. In all 13, the last logged `dragleave` was on a
  list element with `relatedTarget` outside/null. This pattern is consistent
  with a native drag leaving or cancelling, but `relatedTarget=null` alone does
  not prove that the pointer left the window.
- At `dragend`, `dropEffect` was `move` in 7 failed attempts and `none` in 6.
  `move` did not correspond to a delivered drop in those traces, so it is not a
  sufficient success signal. No `mouseup` was logged; native drag sessions may
  suppress it, so its absence does not prove that release did not occur.
- No root cause has been established. The evidence does not justify attributing
  the failure to Chrome, Linux, Wayland, a child target or a particular
  application event handler.

## Acceptance criteria

- A focused, reproducible test or controlled trace identifies the event
  sequence that distinguishes successful drops from failed attempts.
- The chosen fix prevents silent failed reorders without reordering after
  Escape, cancellation, release outside the valid list or stale target state.
- Reorder remains exactly-once and continues to preserve active selection,
  drafts and concurrent collection updates.
- Repeated controlled attempts in the affected environment complete without
  missing drops; record browser version and platform. Compare another browser
  or platform when available before claiming a browser-specific defect.
- Compare Firefox and Chrome/Chromium on the same machine with equivalent
  source/target paths and release timing; record exact browser versions and
  Linux session/backend details where available.
- Diagnostics capture `dragenter`, `dragleave`, `dragover`, `drop`, `dragend`,
  pointer release/cancel, Escape, final coordinates/hit target and environment,
  remain available until the drag ends or the editor is explicitly disposed,
  and do not flood the normal console by default.
- Diagnostic logs are visibly separated from application output, with an
  explicit opt-in for per-event console logging separate from diagnostic
  collection, and a dedicated structured log download. Collection must not
  write per-event entries to the normal console by default. Each file contains
  exactly ten completed attempts unless the user explicitly requests a partial
  diagnostic export.
- The page-to-single-description transition disposes the page editor's drag
  diagnostics when the last page disappears.
- Focused reorder and architecture checks pass; no unrelated UI behavior or
  project-page ordering contract changes.

## Progress

- [x] Add opt-in drag event logs with browser/platform and final drag-end data.
- [x] Confirm that failed attempts are not explained by a pending reorder or
      observed list re-render in the captured traces.
- [x] Review the proposed synthetic `dragend` fallback with Terra and reject it
      as unsafe without a reliable release/cancellation distinction.
- [ ] Complete diagnostic disposal for the transition from page mode to a
      single description when the last page is removed.
- [ ] Run a controlled browser/platform comparison and identify the cause.
- [ ] Implement and verify the smallest safe fix.
