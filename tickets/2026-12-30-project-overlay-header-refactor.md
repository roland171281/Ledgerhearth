# Project overlay header and project-scoped search

Status: DONE

## Problem and goal

The project overlay header gives too much visual weight to secondary actions,
while its project search is hidden in the overflow menu. Opening that search
currently shows the global palette's `Befehle` / `Suche` tabs and a removable
project scope. This makes the project context easy to lose and exposes
irrelevant commands while the user is searching project content.

Keep the project header on one row where the available width allows it, make
search directly discoverable, and keep project search fixed to the project
that opened it. The user requested a plain close `X`, a compact Done action,
and a magnifier outside the overflow menu. Narrow layouts may wrap controls
when needed to avoid clipping.

## Scope

- Refine only the project overlay's top header; leave other application headers
  and their actions intact.
- Replace the text close control with an icon-only `X` while preserving the
  existing close behavior and Escape shortcut. Give it an accessible name and
  tooltip.
- Replace the separate complete/reopen controls with one task-style status
  toggle. Active projects show `Open`; completed projects show the green `Done`
  pressed state and the same control reopens them.
- When a project is archived, show `Archiviert` on the same control in a gray
  state; clicking it reopens the project. Preserve owner-only access.
- Move the project search entry point out of the three-dot menu. Keep the
  overflow menu for secondary project actions such as sharing, archiving, and
  deletion.
- Reuse the central content-search controller and API. Do not create a second
  project-only search implementation.
- When search opens from a project, show only search: hide the `Befehle` / `Suche`
  mode tabs, lock the active project scope, and hide both the scope-clear control
  and project-name scope display. Search results and type filters remain limited
  to the project that opened the surface.
- Keep the global command palette and its global search behavior available
  outside the project overlay.
- Preserve existing search result navigation, keyboard controls, loading,
  error, authorization, and return-focus behavior. (The existing palette does
  not paginate results.)
- Keep the layout usable at narrow window widths without hiding or overlapping
  the title, member controls, search, completion, overflow, or close actions.

## Design decision

Use a single horizontal header flow: editable project title, member controls,
a magnifier button, the Done toggle, the existing overflow menu, and an
icon-only close button. Keep the overflow menu for sharing, archiving, and
deletion. The project search surface reuses the central palette in a locked
search-only mode.

## Acceptance criteria

- The selected header proposal is implemented with a focused production diff.
- The close control is visibly an `X`, has a useful accessible name/title, and
  still closes by click and Escape.
- The status toggle uses the task completion control's visual language and
  matches the height of the other header controls. It completes an active
  project, reopens a completed project, and shows a gray `Archiviert` state that
  reopens an archived project. Its accessible toggle name remains stable.
- Project search is directly available from the header and absent from the
  overflow menu.
- Project search opens in search-only mode. There is no `Befehle` tab or
  command result in this surface, and the project scope cannot be cleared or
  changed while it is open.
- Results remain scoped to the originating project across query edits, content
  type filters, and retry. Existing central search behavior is reused; this
  change does not claim to add pagination.
- Opening and closing search keeps keyboard focus behavior usable and returns
  focus to the project header search control.
- Global command/search palette behavior outside a project remains unchanged.
- The overflow menu closes when the user clicks outside it and after selecting
  an action; its outside-click listener is removed with the overlay.
- Escape in the project sharing dialog closes only that dialog, keeps the
  project open, and returns focus to the current sharing trigger after a member
  refresh replaces the original members panel.
- Focused UI tests cover project scope lock, hidden command mode, Done and
  archived toggles, outside-click menu dismissal, accessible header controls,
  narrow-width geometry, and preserved global palette behavior.

## Non-goals

- Reworking the project members panel or title editor.
- Changing the global command palette design outside its project-locked mode.
- Adding another search controller, endpoint, or dependency.
- Changing project sharing, archive, delete, or completion semantics.
