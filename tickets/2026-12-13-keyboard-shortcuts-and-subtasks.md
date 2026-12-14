# Keyboard shortcuts, command palette and subtask shortcut

Cross-reference: GitHub issue #3 (`Add a command palette and keyboard-first
navigation`).

Status: implemented (pending release).

## Background

Research across browser-based products (GitHub, Linear, Slack, Gmail, Notion,
Figma, VS Code Web, Superhuman/Raycast) shows a layered pattern:

1. **One global modifier shortcut** for the command palette:
   `Ctrl/Cmd+K` (GitHub, Linear, Slack, Superhuman, Raycast).
2. **Focus-scoped single keys** for frequent in-app actions:
   `N` (new), `/` (search), `?` (help), Gmail's `c/j/k/e`.
3. **Leader sequences** for navigation:
   `G` then `I/T/O/D` (GitHub, Gmail, Linear), with a short timeout and
   discoverability through a `?` overlay.

Single-key shortcuts must never fire while an input, textarea, select,
contenteditable or an IME composition is active. Modifier shortcuts are
reserved for actions that must work from anywhere.

## Goal

Add a keyboard-first layer to myTODOs without breaking the existing
`Esc` staircase or interfering with typing.

## Requirements

### R1 — Central shortcut handling

- One shortcut registry/dispatcher instead of scattered key handlers.
- Every shortcut declares:
  - key/chord/sequence
  - scope (global, view, task dialog, palette)
  - whether it works inside inputs/contenteditable
- Guards:
  - `input`, `textarea`, `select`, `[contenteditable]`
  - `event.isComposing` / `keyCode === 229`
  - modifier checks
  - current focus, not only `event.target`
- Browser-reserved shortcuts must not be claimed blindly.

### R2 — Command palette

- `Ctrl/Cmd+K` opens the palette, also when an input is focused.
- Dialog/listbox semantics with focus trap and focus restoration.
- Arrow keys/Home/End, Enter to execute, Esc to close.
- Fuzzy filtering across commands and tasks.
- Context-aware commands for the current view and selected task.
- Each command shows its shortcut.
- Initial commands:
  - create task (optionally using typed title)
  - open task by title
  - switch view
  - create/open tag
  - open account/help
  - view-specific sort/filter actions

### R3 — Focus-scoped single keys

- `N`: new task in the current context.
- `/`: focus the search/filter of the current view.
- `?`: open the shortcut help overlay.
- `Esc`: keep the existing staircase:
  popover → dialog/overlay → palette/filter → no-op.
- These fire only outside inputs/contenteditables and outside IME composition.

### R4 — Subtask shortcut in the task dialog

The task dialog currently has `+ Unteraufgabe`, but no keyboard shortcut.

Proposed shortcut:

```text
Ctrl/Cmd+Shift+S
```

Behavior:

- Only while the task dialog is open.
- Creates a new subtask and focuses the subtask title.
- Promotes a draft task first, matching `addSubtask()`.
- Works from the title/editor as a modifier shortcut.
- Does nothing in list, calendar or palette views.
- Also available as a palette command (`Unteraufgabe hinzufügen`) with the same
  shortcut shown.
- No `S`-only shortcut: the task dialog usually has title/editor focus, so a
  bare `S` would type instead of adding a subtask.

Open question: `Ctrl/Cmd+Shift+S` may collide with "Save page as" in some
browsers. Alternative: `Ctrl/Cmd+Shift+U` (Unteraufgabe). Decide before
implementation.

### R5 — Help and discoverability

- `?` opens a shortcut overview.
- Palette entries display shortcuts.
- Task dialog tooltips show the subtask shortcut.
- Shortcuts documented in README/docs.
- A shortcut must not exist only in code.

### R6 — Optional leader sequences

Only after R1–R5 are stable:

- `G I` Inbox
- `G T` Today
- `G O` Overview
- `G D` Diary
- Short timeout (about 1 s), cancellable, with a small `G …` hint.
- Not part of the first implementation unless explicitly requested.

## Browser conflicts

- `Ctrl/Cmd+K`: intercept with `preventDefault()` while the page is focused.
- `/`: intercept for Firefox Quick Find.
- Do not claim `Ctrl/Cmd+P`, `Ctrl/Cmd+F`, `Ctrl/Cmd+W/T`,
  `Ctrl/Cmd+1–9`.
- Avoid `Alt+…` combinations.

## Acceptance criteria

- [x] Shortcut dispatcher ignores inputs/contenteditables/IME.
- [x] `Ctrl/Cmd+K` opens the palette from anywhere in the app.
- [x] Palette is fully keyboard-operable and restores focus on close.
- [x] `N`, `/`, `?` work only in the intended context.
- [x] `Esc` staircase remains intact.
- [x] `Ctrl/Cmd+Shift+S` adds and focuses a subtask in the task dialog.
- [x] Palette command for subtasks works and shows the shortcut.
- [x] Shortcut help overlay lists all bindings.
- [x] Browser-reserved shortcuts are not broken.
- [x] E2E tests for guards, palette, subtask shortcut and Esc staircase.
