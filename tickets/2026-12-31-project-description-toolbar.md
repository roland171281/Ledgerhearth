# Project Description Toolbar Layout

Status: DONE

## Goal

Keep the project description header and editor toolbar easy to scan while
preserving the existing search, edit-lock, collapse and maximize behavior.

## Scope

- Center **Bearbeiten / Sperren** in the description header. The rest of the
  header remains clickable to collapse the description, and the maximize
  control remains independently clickable.
- In single-description edit mode, place **Seite hinzufügen** without an icon
  immediately after **Einfügen**. It creates a new, empty project page; the
  existing description remains intact.
- Keep Undo and Redo on the right, with a short divider directly after Redo;
  keep the existing project-scoped search at the far right.
- Preserve existing search behavior and theme adaptation using the established
  semantic color tokens. Keep responsive toolbar wrapping. Do not add a
  separate save action or change page permissions.

## Acceptance criteria

- [x] **Bearbeiten / Sperren** is centered and does not block collapse or
      maximize interactions; the remaining header area still collapses the
      description.
- [x] In single-description edit mode, the icon-free **Seite hinzufügen**
      button immediately follows **Einfügen** and creates a new empty page.
- [x] Undo/Redo remain right-aligned, the divider follows Redo, and search
      remains at the toolbar's right edge in locked and editing states.
- [x] Existing project search, page editing and theme behavior remain intact.
- [x] Pending page creation stays disabled through lock/unlock and cannot
      update a different project if the overlay switches before the request
      completes; linked instances for the same project update together.
- [x] Terra's final read-only review found no remaining concrete defects;
      relevant browser and full-suite checks pass.

## Implementation progress

- [x] Center the header edit toggle while retaining the collapse hit area.
- [x] Move and relabel the page-add action without changing its callback.
- [x] Place the history divider after Redo and keep search right-aligned.
- [x] Complete Terra review and verification; the user confirmed native page
      drag works in the browser.
