# Day view: confusing task list and "done that day" section

## Problem
- In the day view (past days / non-today diary day), tasks are shown that were not actually worked on that day, which is confusing.
- The separate bottom section "Erledigt an diesem Tag" ("Done that day") is also confusing/redundant.
- This makes the day view harder to read than the HEUTE view, even though both represent a day's work.

## Current behavior (reference)
- HEUTE uses grouped sections inside the task card (e.g. overdue / due today / in progress / worked today / done) and does not show a separate bottom "done that day" card.
- Non-today day view shows "worked" tasks in the task card and a separate "Erledigt an diesem Tag" card at the bottom (`public/js/views/day-view.js`, `dayTasks()` in `public/js/core/task-store.js`).

## Suggested direction (preferred)
- Make the non-today day view behave like HEUTE, but **without due-date groups** (no "overdue" / "due today"), since due-date grouping is not meaningful the same way for an arbitrary past day.
- Show the day's tasks in the same grouped style as HEUTE (worked/done context) instead of the current split between the main list and a confusing bottom "done that day" section.
- Only show tasks that are actually relevant to that day (e.g. worked on that day / completed that day as appropriate) — no unrelated tasks.

## UX details to decide during implementation
- Which groups to keep for a past day (e.g. "Bearbeitet" / "Erledigt"; whether "In Arbeit" makes sense for a historical day).
- Label wording for past days (avoid "Heute ..." labels where misleading).
- Whether the bottom "Erledigt an diesem Tag" card is removed in favor of an in-list "Erledigt" group (as HEUTE does).
- How the counters/subtitle should reflect the new grouping.

## Acceptance criteria
- [ ] Non-today day view no longer shows tasks that were not worked on/relevant to that day.
- [ ] The confusing separate bottom "Erledigt an diesem Tag" section is replaced by the clearer HEUTE-like grouping (without due-date groups).
- [ ] Group labels/counts are correct for past days (no misleading "today" wording).
- [ ] HEUTE view behavior remains unchanged.
- [ ] Covered by a regression test (render a past day with worked/done/unrelated tasks and assert only relevant tasks/groups appear).

## Scope/notes
- Frontend only: `public/js/views/day-view.js` (and possibly shared grouping/helpers/styles/locales).
- No backend/data model change.
