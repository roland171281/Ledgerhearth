# Project page ordering

Status: DONE

## Goal

Let project owners and editors reorder pages directly in the side rail with a mouse or trackpad, and provide keyboard-accessible move-up and move-down actions. Keep the saved order after reopening the project. Touch dragging is out of scope for this slice.

## Scope

- Make the entire page row draggable with native HTML drag and drop and show a clear before/after drop marker.
- Support keyboard reordering without extra controls: Space starts/finishes, arrow keys move the focused page, and Escape cancels. Preserve the existing arrow-key page selection behavior outside reorder mode.
- Keep viewers read-only and do not change the existing order API or authorization rules.
- Preserve the active page and in-memory page records/drafts while saving order. Prevent overlapping order requests and avoid applying stale order responses over newer collection changes.
- On failure, restore the prior visible order and announce the error to assistive technology without adding a visible status panel.
- Reuse `api.reorderProjectPages`; add no dependencies or server changes.

## Acceptance criteria

- A writer can reorder pages by dragging a page handle; the new order survives project close and reopen.
- A keyboard user can move the focused page up or down without extra buttons and receives an accessible success/failure announcement.
- Reordering does not switch the active page or discard a page draft, including while a page save is pending.
- Viewers see no reorder controls and cannot change order.
- Failed persistence restores the prior order and leaves the current page and draft intact.
- Focused UI regression coverage verifies drag reorder, keyboard reorder, persistence, viewer restrictions, and failure recovery. Existing API authorization tests remain the permission boundary.
- Relevant page UI tests and architecture checks pass; run the desktop test after the browser module changes.

## Implementation notes

The page editor session owns page order and active-page state. Wire the existing order API through the project description host as an optional callback so task/day page editors remain unchanged. Keep drag event handling and keyboard actions in the existing page rail/session responsibility unless the implementation demonstrates a cohesive reason to extract a small module.

## Progress

- [x] Confirmed the existing project page ordering endpoint and client API can be reused.
- [x] Confirmed the user accepts mouse/trackpad and keyboard support; touch is deferred.
- [x] Implement whole-row drag and keyboard reorder with persisted order.
- [x] Add focused regression coverage for drag, keyboard, viewers, persistence, failed writes, SSE changes and pending saves.
- [x] Run focused page, API authorization and architecture checks.
- [x] Obtain read-only Terra review and close this ticket.
