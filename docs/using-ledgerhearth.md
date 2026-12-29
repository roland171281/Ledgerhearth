# Using Ledgerhearth

This guide covers the main search and rich-document features in the browser
and desktop app. The same rich editor is used for task and subtask notes,
project descriptions, project pages and diary notes. Comments use plain text
fields. Some actions, such as internal links, are available only in supported
document contexts.

## Search content

Open Search with the magnifier in the sidebar logo row, or press `Ctrl/Cmd+K`
and choose **Search**. The other palette tab, **Commands**, is for app actions
and view navigation. `/` focuses the current view's local filter instead.

Search looks through readable task titles and notes, projects, project pages,
task comments, project comments and diary notes. It does not search tags,
waiting-for fields or subtask notes. Enter one or more words; every word must
match, but word order does not matter. Each word can match the start of a
longer word (for example, `Griechen` can find `Griechenland`). The palette
shows up to 12 results for a query.

Use the badges to show all results or narrow them to tasks, projects, pages,
comments or diary notes. Once a search completes, badges show matching counts.
When Search is opened from a project, it can be scoped to that project; clear the
project chip to search across all readable content again. In task lists, the
local filter opened with `/` searches title, tags, waiting-for and note text.

Choose a result to open its task, project, project page or diary day. A comment
result opens its parent item and moves to the matching comment.

## Edit rich text

The editor toolbar has menus for text and headings, lists, code and quotes,
paragraph layout, and inserted content. Select text to show the floating
formatting bar. Use that bar for inline formatting and links.

### Text and paragraph formatting

- The selection bar supports bold, italic, underline, strikethrough, inline
  code, superscript and subscript. `Ctrl/Cmd+Space` clears formatting from the
  selection or current block.
- Use the **Text color** and **Highlight** controls in the selection bar to
  choose or clear text and marker colors.
- The paragraph menu sets left, center, right or justified alignment and
  increases or decreases paragraph indentation.
- Lists include bullets, numbering and checklists. The list keys `Tab` and
  `Shift+Tab` indent and outdent list items.
- Callouts can be inserted as information, warning or decision blocks.

### Tables, images and formulas

Use **Insert** to add a table, image, formula, formula block or screenshot.
Images can also be pasted, dropped into the editor or uploaded. Select a table
cell to use its contextual controls for rows, columns, cell text alignment and
cell background color.

Inline formulas can be typed as `$…$` or `\(…\)`; display formulas can be
typed as `$$…$$` or `\[…\]`. Click a rendered formula to edit its LaTeX source.
See [Keyboard shortcuts](keyboard.md#formula-popover) for formula editing keys.

### Mermaid diagrams

Insert a code block, then choose **Mermaid** as its language in the code-block
language control. The editor renders the source as a diagram. Use **Quelltext**
and **Diagramm** to switch between source and preview, or **Maximieren / Zoom**
to open the larger view and adjust its zoom.

### Internal links and backlinks

In a task's main note, a project description or a project page, optionally
select text, then choose **Interner Link** from the **Einfügen** menu or the
`/` slash menu. Browse the grouped targets or filter them by title, then choose
a readable task, project or project page. Without a text selection, the target
title is inserted as link text. Use **Externer Link** for a URL. Clicking an
internal link opens the linked item in a new overlay layer, so closing it
returns to the document you came from.

The **Backlinks** section appears below the document when other documents link
to it. Expand it to see the source and a short excerpt, then select an entry to
open that source. Backlinks, comments and history share the compact expandable
section row; sections start collapsed.

Internal-link editing is not available in subtask notes or diary notes. Those
fields retain the other rich-editor actions. Comments are plain-text fields
without the rich-editor toolbar.

## Project pages and sharing

Open a project to see its description and tasks. Use **Teilen** in the project
window to manage membership; this control is available to project owners.
Projects with pages show a page rail beside the active document. Select a page
to switch documents; use the **+** button to create another page. To create
the first page, use **Seite** (Page) in the project-description toolbar. Once
pages exist, the description is hidden while the page editor is active. Project
owners and editors can create, edit and delete pages. Page reordering is
available through the API. Editors may change only the project description in
project metadata; names, colors, icons and sort order remain owner-only.

Project owners can share a project with other users as owners, editors or
viewers. Membership gives access to project content according to the assigned
role; personal data remains private. To transfer a task, change its
**Eigentümer** (Owner) field in the task overlay. A member who owns tasks in
the project cannot be removed until those tasks are transferred to another
owner. The last project owner cannot be removed or demoted. Removing a member
removes their membership-based access to shared tasks and pages, but does not
revoke access to attachments they uploaded. Deleting the last project page
restores the single-description view. See the
[security guide](security.md) for the authorization model and the
[API guide](api.md#projects) for exact permissions.

## Format portability

Project pages can use the canonical block document format. Task notes,
subtask notes, project descriptions and diary notes use HTML storage. Markdown
output supports common formatting, tables and LaTeX formulas. Text colors are
HTML-specific and do not round-trip through Markdown; marker/highlight colors
do. See [the document format ADR](adr/0001-canonical-document-format.md) for
the storage and conversion contract.
