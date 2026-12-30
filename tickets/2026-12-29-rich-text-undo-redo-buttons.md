# Undo/Redo Buttons for Rich-Text Fields

Status: DONE

## Existing behavior

The shared rich-text editor already has a local undo/redo history in
`public/js/components/rich-editor/fn-core-history.js`. `Ctrl+Z` or `Cmd+Z`
undoes; `Ctrl+Shift+Z`/`Cmd+Shift+Z` and `Ctrl+Y`/`Cmd+Y` redo. Browser
`beforeinput` undo/redo events also use this history. The toolbar has no visible
undo/redo controls yet.

This history applies to rich-text fields such as task and project notes,
project descriptions, and project pages. Ordinary single-line inputs and
comment fields do not use the shared editor history and are outside this ticket.

## Goal

Make undo and redo available through clear, accessible toolbar buttons in every
instance of the shared rich-text editor. The buttons must use the same history
as the existing keyboard commands.

## Scope

- Add Undo and Redo buttons to the right end of the rich-text toolbar, after
  its flexible spacer. Keep formatting controls on the left.
- Provide German labels, accessible names, and matching icons.
- Disable each button when its corresponding history step is unavailable, and
  update the state after edits, undo, redo, and history reset.
- Preserve the editor selection and focus when a button is activated.
- Keep the controls unavailable in read-only editors.
- Preserve the existing snapshot behavior for text, tables, images, formulas,
  and code blocks.

## Acceptance criteria

- [x] Undo and Redo buttons work in task and project notes, project
      descriptions, and project pages.
- [x] Button and keyboard actions move through the same history. A new edit
      after Undo discards the Redo branch as before.
- [x] Buttons reliably reflect available Undo/Redo steps and cannot be used in
      read-only editors.
- [x] Button actions preserve focus and restore the expected text selection.
- [x] Regression tests cover initial and updated button states, button Undo and
      Redo for text and a structured element, read-only behavior, and existing
      keyboard shortcuts.

## Implementation progress

- [x] Place the controls after the toolbar spacer so the group stays at the
      right end while the existing toolbar can wrap on narrow screens.
- [x] Wire button state to the existing debounced snapshot history and route
      activation through the current Undo/Redo methods.
- [x] Add targeted E2E coverage and run the relevant browser and architecture
      checks.
- [x] Obtain a focused Terra review and resolve any concrete findings.

## Verification

- `tests/ui.editor-integration.e2e.test.js` and `tests/ui.pages.e2e.test.js`:
  11/11 passing.
- `tests/architecture.test.js`: 7/7 passing.
- `node --check` passed for all changed JavaScript files; `git diff --check`
  passed.
- Terra's final read-only review found no remaining concrete issues.
