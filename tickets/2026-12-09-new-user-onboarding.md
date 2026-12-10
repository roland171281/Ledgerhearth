# New user onboarding

## Problem
- New users land in the app without guidance and may not understand the core GTD flow (capture -> work -> daily overview).
- This affects both cases: a fresh instance after first setup and an invited user joining an existing instance.
- Empty lists/views can look like "nothing works" rather than "nothing captured yet".

## Goal
- A new user understands the basics within < 60 seconds: where to capture, where to work, where to see the daily overview.
- Non-blocking and dismissible; discoverable again later.
- Works across devices for the same user.

## Proposed solution (layered, recommended: A + B + C)

### A) First-run welcome modal (once per user, dismissible)
- Trigger: authenticated user with no tasks and no completed onboarding marker.
- Content (short, 3 bullets): capture in INBOX (quick-add + Enter), work in WORKING ON, review the day in HEUTE/Diary (hours/notes).
- Actions: "Start with sample tasks" (recommended) and "Start empty" (primary/neutral). Optional "Short tour" link.
- Dismiss/choice marks onboarding as completed; add a way to reopen from Settings ("Show onboarding" / "Load sample data").
- Persist marker per user server-side (user settings/field) so it is consistent across devices; localStorage only as fallback.

### B) Sample data as a self-explaining GTD walkthrough (recommended)
- Create a small, realistic set of tasks across lists via existing task APIs (or a small idempotent server endpoint, e.g. `POST /api/onboarding/sample` / `DELETE /api/onboarding/sample`).
- Example set: INBOX "Capture an idea here (type above + Enter)"; WORKING ON "Open this task - add a note/subtask" (with 1 subtask); BACKLOG "Something for later"; WAITING "Waiting for: reply from ..." (waiting_for set); one task with a today's worklog entry so HEUTE is not empty.
- Clearly marked as examples (e.g. tag `onboarding` or prefix), fully deletable like normal tasks.
- Show a small banner "Sample data loaded - you can delete it anytime" with a "Remove sample data" action (removes only the seeded sample tasks).

### C) Contextual empty states (permanent, always useful)
- Even without onboarding, empty views should explain the next action.
- INBOX: "Empty. Capture a task above with quick-add."
- WORKING ON: "Nothing in progress. Drag/start a task here."
- WAITING: "Nothing waiting. Set 'Waiting for ...' on a task."
- HEUTE: "Nothing planned today. Work on a task or pick one from Inbox."
- DONE/Diary: short hint about completed/booked time.
- Inline, small, non-blocking.

### D) Optional (later): 3-step coachmarks
- Only if A-C are not enough: highlight quick-add -> list/drag -> HEUTE. Skippable.
- Higher maintenance/risk of breaking on UI changes; defer.

## Suggested first-60-seconds flow
1. First setup/login -> welcome modal.
2. Click "Start with sample tasks" -> sample tasks created, land on HEUTE (shows an entry) + hint "Open INBOX to capture your first own task".
3. User completes/moves a sample task -> concept learned; samples can be removed.

## UX decision needed
- Confirm the default action emphasis in the modal ("Start empty" vs "Start with sample tasks").
- Decide whether sample-data seeding is done client-side via existing APIs or via a dedicated idempotent server endpoint (preferred for clean "remove sample data").
- Decide final copy and where to surface "Show onboarding again" in Settings.

## Acceptance criteria
- [ ] First-run modal appears once for a new user (no tasks / onboarding not completed) and never blocks normal usage.
- [ ] "Start empty" and "Start with sample tasks" both work; choice is persisted per user across devices.
- [ ] Sample data covers INBOX/WORKING ON/BACKLOG/WAITING and makes HEUTE non-empty; sample data can be removed in one action without affecting user tasks.
- [ ] Contextual empty states are shown for empty INBOX/WORKING ON/WAITING/HEUTE (and DONE/Diary where sensible).
- [ ] Onboarding can be reopened from Settings.
- [ ] Texts are available in DE/EN via existing i18n.
- [ ] Covered by automated tests (modal trigger/dismiss persistence, sample-data seed/remove idempotency, empty-state rendering).

## Scope/notes
- Frontend: welcome modal + empty states + settings entry (`public/js/...`, styles, locales).
- Backend (likely): per-user onboarding marker and optionally sample-seed/remove endpoint (`server/` + API).
- No breaking changes to existing task data; sample data must be clearly identifiable and safely removable.
