# Keyboard shortcuts

myTODOs uses a layered shortcut model: one global command palette, focus-scoped
single keys, and optional `G` navigation sequences.

## Global

| Shortcut | Action |
|---|---|
| `Ctrl/Cmd+K` | Open the command palette (works inside inputs and the editor) |
| `N` | New task in the current context |
| `/` | Focus the search/filter of the current view |
| `?` | Open the shortcut overview |
| `Esc` | Close the topmost layer: palette/help → popover → task dialog → filter |

Single-key shortcuts do not fire while an input, textarea, select or
contenteditable is focused, or while an IME composition is active.

The sidebar footer also has a keyboard-icon button next to **Konto**; it opens
the same overview and returns focus to the button when closed.

## Task dialog

| Shortcut | Action |
|---|---|
| `Ctrl/Cmd+Shift+S` | Add a subtask and focus its title |
| `Esc` | Close the task dialog |

The subtask shortcut also works from the title and note editor because it is a
modifier shortcut. It is available as a command in the palette as well.

## Navigation sequences

The first key starts a one-second sequence. A small `G …` hint appears; any
other key cancels the sequence.

| Shortcut | Action |
|---|---|
| `G I` | Inbox |
| `G T` | Today |
| `G O` | Overview |
| `G D` | Diary (week view) |

## Command palette

`Ctrl/Cmd+K` opens a dialog with filtered commands:

- create a task (the typed query becomes the title)
- open a task by title
- switch views
- focus search or open filters in list/overview views
- change the sort order
- open tags, account settings or the shortcut overview

The palette is keyboard-operable with arrow keys, Home/End, Enter and Escape.
Focus returns to the previously focused element when it closes, unless that
element was the document body.

## Reserved browser shortcuts

The app does not claim `Ctrl/Cmd+P`, `Ctrl/Cmd+F`, `Ctrl/Cmd+W/T` or
`Ctrl/Cmd+1–9`. `Ctrl/Cmd+K` and `/` are intercepted with `preventDefault()`
while the page is focused.

## Implementation

- `public/js/components/command-palette.js` — palette dialog/listbox.
- `public/js/components/shortcut-help.js` — `?` overview.
- `public/js/main.js` — global shortcut dispatcher, command list and `G`
  sequences.
- `public/js/views/task-overlay.js` — `Ctrl/Cmd+Shift+S` target through
  `addSubtaskToCurrent()`.

## Testing

`tests/regressions.e2e.test.js` covers the input/IME guard, palette open/filter/
create, focus restoration, help overlay, `G` navigation, subtask shortcut and
the `Esc` staircase.
