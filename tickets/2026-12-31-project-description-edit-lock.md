# Project Description Edit Lock

Status: DONE

## Goal

Prevent accidental changes to project descriptions by opening every project
description in a locked, readable state. Owners and editors explicitly enter
edit mode with a **Bearbeiten** button.

## Scope

- Apply the lock to the single project description and all project pages in
  every project.
- Start locked whenever a project overlay opens. Keep the edit state while
  switching pages in that project; reset to locked when the overlay closes or
  switches to another project.
- Owners and editors can use **Bearbeiten** to unlock the description and page
  editor. The action shows a small pencil icon before **Bearbeiten** and
  changes to a lock icon with **Sperren** while editing is enabled. Viewers
  remain read-only and do not get an unlock action.
- While locked, prevent description and page-content edits, page-title edits,
  and page-structure changes including page creation, deletion and reordering.
  Keep page navigation and reading actions available.
- Keep the existing autosave behavior when editing. Add no save button,
  confirmation flow, persistent preference or API permission change.
- Keep the project-scoped search, outline navigation, links, collapse and
  maximize behavior available while locked.
- Do not apply this lock to task notes, subtask notes, diary notes or other
  rich-text fields.

## Acceptance criteria

- [x] A project opens with its single description or active page non-editable;
      owners and editors see **Bearbeiten**, while viewers cannot unlock it.
- [x] Clicking **Bearbeiten** enables editing for the project description,
      page content and page titles, including page creation, deletion and
      reordering; existing autosave persists changes as before.
- [x] Switching pages keeps the current project's edit state. Closing the
      project or switching to another project resets the state to locked.
- [x] Locked content and page titles cannot be changed through typing, paste,
      image/table editing, editor commands or page-structure actions.
- [x] Search, outline navigation, page navigation, link navigation, collapse
      and maximize remain usable while locked.
- [x] Existing task, subtask and diary rich-text editing behavior is unchanged.
- [x] Focused browser tests cover owner/editor/viewer behavior, project and
      page transitions, edit persistence, locked search/outline use, and the
      unchanged non-project editors.

## Implementation notes

The current rich-editor `readOnly` mode also hides its toolbar, and the pages
editor uses the same flag to disable page-management actions. Do not apply that
coarse behavior blindly: retain non-mutating project search and navigation
while ensuring locked content and page structure cannot be changed. Keep the
lock as UI session state; existing server authorization remains authoritative.
