# Task dialog: native dropdowns look out of place

## Problem
The task dialog now uses compact field pills for `Liste`, `Priorität`, `Tags`
and `Fällig`. The labels and triggers look consistent, but the two native
`<select>` menus (`Liste`, `Priorität`) still open as OS-native dropdowns. Their
arrow, spacing, colors and menu surface do not match the calm field-pill design.

Screenshot: `/tmp/overlay-close-right.png`

## Scope
- Task dialog / new-task dialog:
  - `Liste` (`#f-list`)
  - `Priorität` (`#f-prio`)
- Align the menu surface with the existing tag dropdown.
- Do not change the task data model or list/priority values.

Out of scope for this ticket:
- Global sort/filter selects in list/overview/tags views.
- Admin/user-management selects.
- A full design-system rewrite.

## Current behavior
- Native `<select>` inside `.field-pill`.
- OS/browser popup styling, native arrow.
- Selected value is visible, but the menu feels detached from the pill.
- The tag editor already has a custom dropdown surface that fits the app better.

## Options
### A. Custom accessible listbox (recommended)
Replace the native select with a button trigger plus a custom listbox popover.

```text
[ LISTE │ INBOX ▾ ]
        ┌──────────────┐
        │ ● INBOX      │
        │   WORKING ON │
        │   BACKLOG    │
        │   WAITING    │
        └──────────────┘
```

- Trigger stays inside the field pill.
- Menu uses `var(--card)`, border, shadow and accent selected state.
- Keyboard: Enter/Space opens, Arrow keys move, Enter selects, Escape closes,
  focus returns to trigger.
- `role="listbox"` / `role="option"`, `aria-expanded`, `aria-activedescendant`.
- Outside click closes.
- Priority menu shows `1 (kritisch)` … `5 (niedrig)`.

Trade-off: more code and accessibility work than a native select.

### B. Keep native select, style only the trigger
- `appearance: none`, custom chevron, field-pill border.
- Native menu remains OS-styled.

Trade-off: minimal change, but the actual dropdown still looks out of place.

### C. Native select with custom menu overlay
Not recommended: native popups cannot be styled consistently; this usually
ends up as a fragile hybrid.

## Recommendation
Option A for `Liste` and `Priorität`, reusing the visual language of the tag
dropdown. Keep the native select as a fallback only if a custom listbox cannot
meet keyboard/screen-reader requirements.

## Acceptance criteria
- No native `<select>` popup in the task dialog.
- Trigger looks like part of the field pill and keeps the accent label.
- Menu matches card surface, border radius and shadow used by the tag dropdown.
- Selected option is visibly marked (not color only).
- Keyboard and screen-reader operation works without a mouse.
- Escape closes the menu and returns focus to the trigger.
- Outside click closes the menu.
- Works in light and dark themes and with all font sizes.
- Existing list/priority values and API payloads are unchanged.
- Tests cover open/close, keyboard selection, selected state and persistence.
