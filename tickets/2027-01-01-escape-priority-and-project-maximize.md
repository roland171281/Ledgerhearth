# Escape Priority and Project Card Maximize

Status: DONE

## Goal

Make Escape dismiss exactly the topmost active UI layer. In a project overlay,
Escape should first restore a maximized description or task card and keep the
project open; a later Escape may close the project.

## Scope

- Define and implement one consistent Escape priority across global overlays,
  linked overlays, editor popovers, local pickers and maximized project cards.
- Preserve existing close, cancel, focus-return and keyboard behavior except
  where current propagation causes more than one surface to react to one key.
- Keep linked task/subtask overlays above the project they were opened from.
- Include the day-notes maximize overlay used by both **Heute** and the day view.
- Include account/settings, nested admin prompts, revision previews and the trash window.
- Do not change click-to-close behavior, menu presentation, overlay stacking or
  non-Escape shortcuts.

## Findings

- Project description and task maximize controls only toggle a `maximized` CSS
  class in `project-overlay-shell.js`. Neither the app Escape staircase nor the
  linked overlay stack checks that state before closing the project.
- The day-notes overlay closes on Escape without checking `defaultPrevented` or
  stopping propagation. Escape handled by an editor menu can therefore also
  minimize the notes overlay, and Escape from notes continues to the global
  handler.
- The tag editor closes its suggestions and blurs on Escape without consuming
  the event, so the containing task or subtask overlay can close on the same
  keypress.
- The project task picker installs a document capture listener that consumes
  Escape before the bubbling global shortcut handler. If the command palette
  is open while the picker is active, Escape closes the picker and leaves the
  palette open instead of dismissing the topmost palette.
- Several document capture handlers close their surface with
  `stopPropagation()` but do not check `defaultPrevented`. Other listeners on
  the same document can still process the same Escape, so overlapping popovers
  or dialogs can close together.
- The centralized modal fallback did not recognize all `.confirm-backdrop`
  dialogs. Account/settings, admin password prompts, revision previews and the
  trash window could remain open or let Escape continue to an underlying view.

## Acceptance criteria

- [x] With a project description maximized, Escape restores the card and keeps
      the project open; the next Escape closes the project.
- [x] The same sequence works for a maximized project task card.
- [x] In a linked task/subtask overlay opened from a project, Escape dismisses
      the top linked overlay before changing the underlying project card state.
- [x] Each Escape dismisses only one active layer: nested editor menus,
      pickers, dialogs, command palette, day notes, subtasks and overlays follow
      a documented and consistent priority.
- [x] Escape in day notes while an editor menu is open closes only the editor
      menu; a subsequent Escape restores the notes card.
- [x] Escape in tag suggestions closes the suggestions without closing the
      containing task or subtask overlay.
- [x] When the command palette is open over the project task picker, Escape
      closes the palette first and leaves the picker state unchanged.
- [x] Focus returns to the appropriate trigger or editor after each layer is
      dismissed, and existing Escape behavior for other surfaces is covered.
- [x] Focused browser tests cover base and linked project overlays, task and
      subtask overlays, day notes, editor menus and overlapping document-level
      handlers. Relevant static and architecture checks pass.
- [x] Account/settings, nested admin prompts and confirmations, revision preview
      and trash each close before their underlying view and return focus.

## Implementation notes

The app currently handles Escape in `public/js/app/init.js`, linked overlays
handle it in `public/js/core/overlay-stack.js`, and several components add
their own document-capture or local key handlers. Prefer a small shared
topmost-surface contract or a clear priority check over adding another
independent global listener. Do not let an underlying project interpret Escape
while a linked overlay is on top.

## Escape priority

Focused surfaces consume Escape before the document-level handler. This includes
editor menus, tag/day-note surfaces and the command palette, so a focused palette
closes before an underlying dialog. For an unconsumed Escape, the app checks
Mermaid zoom and confirmation/share dialogs, then command palette and shortcut
help, then the top linked overlay (its picker, link popover, subtask, maximized
project card, then overlay), the base project picker, the base task/subtask
overlay, the base project's maximized card, and finally the base project.

## Progress

- [x] Read-only Terra review of the current Escape handlers and overlay stack.
- [x] Implement the priority behavior and regression tests.
- [x] Re-review and verify the accepted scenarios in a browser.
