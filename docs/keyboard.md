# Keyboard shortcuts

Ledgerhearth uses a layered shortcut model: one global command palette, focus-scoped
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

## Text editor

| Shortcut | Action |
|---|---|
| `Ctrl/Cmd+Shift+K` | Insert a link (also without a selection); edit the link at the caret |
| `Ctrl/Cmd+Space` | Clear inline formatting of the selection/block |
| `Ctrl/Cmd+Z` | Undo editor changes |
| `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y` | Redo editor changes |
| `Tab` / `Shift+Tab` in a list item | Indent / outdent the item (`Shift+Tab` on a top-level item turns it into a paragraph) |
| `Tab` / `Shift+Tab` in a code block | Insert two spaces / remove leading spaces |
| `Enter` on an empty list item | Leave the list into a paragraph |
| `Backspace` at the start of a list item | Outdent a nested item, or turn a top-level item into a paragraph |
| `/` at the start of a line | Open the slash menu |
| `$…$`, `\(…\)` | Convert typed inline LaTeX into an inline formula atom |
| `$$…$$`, `\[…\]` | Convert typed display LaTeX into a formula block |
| `ArrowLeft` / `ArrowRight` next to a formula | Move across the formula atom |
| `Backspace` / `Delete` next to a formula | Remove the whole formula (one undo step) |

`Ctrl/Cmd+K` remains the global command palette, including while the editor is
focused.

### Formula popover

Click or double-click a rendered formula to edit its LaTeX source. The popover
shows a live KaTeX preview and inline error message.

| Shortcut / action | Effect |
|---|---|
| `Ctrl/Cmd+Enter` | Apply the formula (inside a block formula textarea, use this because `Enter` adds a line) |
| `Enter` | Apply an inline formula |
| `Esc` | Cancel and return focus to the editor |
| Toggle button | Switch between inline and block formula |
| Empty source + Apply | Remove the formula |

Formulas can also be inserted from the slash menu (`/formel`, `/formelblock`),
the toolbar **Einfügen** menu, by typing `$…$`/`$$…$$` (or `\(…\)`/`\[…\]`)
or by pasting `$…$`/`$$…$$` or canonical `data-math`/`data-tex` HTML. Store
format and editing model: [ADR 0002](adr/0002-formeln-katex-latex-im-ast.md).

## Project pages

| Shortcut | Action |
|---|---|
| `Space` on a page row | Start reordering the page |
| `ArrowUp` / `ArrowDown` | Move the selected page |
| `Space` / `Enter` | Save the new order |
| `Esc` | Cancel reordering |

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

`Ctrl/Cmd+K` opens a dialog with separate **Commands** and **Search** tabs. The
magnifier in the sidebar logo row opens Search directly. Commands include:

- create a task (the typed query becomes the title)
- switch between task lists, Today, week, month, Overview, tags and projects
- open account settings or the shortcut overview

The palette is keyboard-operable with arrow keys, Home/End, Enter and Escape.
Focus returns to the previously focused element when it closes, unless that
element was the document body.

In **Search**, type words to search readable tasks, projects, project pages,
task and project comments, and diary notes. All words must match; each word
can match the start of a longer word. Search does not include tags,
waiting-for fields or subtask notes. Filter badges narrow the result type;
after a search completes, they show matching counts. When opened from a
project, results can be scoped to that project. Selecting a result opens its
task, project, page, comment or diary day. Up to 12 results are shown for one
query.

`/` is separate: it focuses the current view's local filter. In task lists,
that filter matches title, tags, waiting-for and note text.

## Reserved browser shortcuts

The app does not claim `Ctrl/Cmd+P`, `Ctrl/Cmd+F`, `Ctrl/Cmd+W/T` or
`Ctrl/Cmd+1–9`. `Ctrl/Cmd+K` and `/` are intercepted with `preventDefault()`
while the page is focused.

## Implementation

- `public/js/components/command-palette.js` — palette dialog/listbox.
- `public/js/components/shortcut-help.js` — `?` overview.
- `public/js/app/shortcuts.js` — global shortcut dispatcher, command list and
  `G` sequences.
- `public/js/views/task-overlay.js` — `Ctrl/Cmd+Shift+S` target through
  `addSubtaskToCurrent()`.

## Testing

`tests/regressions.e2e.test.js` covers the input/IME guard, palette open/filter/
create, focus restoration, help overlay, `G` navigation, subtask shortcut and
the `Esc` staircase.
