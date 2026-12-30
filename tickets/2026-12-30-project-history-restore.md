# Restore Project History Entries

Status: TODO

## Existing behavior

The project „Verlauf“ panel is currently a read-only audit list. It loads
`GET /api/projects/:id/history` and renders each entry's change deltas, but it
has no preview or restore action. Task history already supports viewing and
restoring a selected revision through `POST /api/tasks/:id/restore`.

Project history is not stored like task history: `project_history` contains
only per-entry `changes`, not a full project snapshot. Project entries can
record project name, appearance, description, status and ordering. Page
changes currently record page IDs and titles only; they do not contain page
body content. Project membership, tasks and comments are not project-history
snapshot fields.

## Goal

Let a user restore an eligible project history entry in the same discoverable
way as a task revision, without changing project identity, membership, tasks,
comments or page content that the selected history entry does not contain.

## Scope

- Add a restore action to eligible project history entries, following the task
  history confirmation and refresh behavior.
- Add a project-history restore API that selects an entry by its stable history
  ID and applies it transactionally to the existing project.
- Store enough revision state for future project history entries to restore an
  exact recorded project state. Plan a safe migration/backfill for existing
  delta-only entries; entries whose state cannot be reconstructed completely
  must be visibly non-restorable instead of applying a partial or guessed state.
- Restore only fields represented by the selected project history revision.
  Preserve the existing project ID, members, tasks and comments.
- Respect current project roles. Viewers cannot restore. Editors may restore
  fields they can edit; restoring an owner-only lifecycle state requires the
  owner. Mixed entries must not partially apply when the acting role cannot
  restore every field in that entry.
- Project history contains only page IDs and titles, not page bodies. Do not
  recreate missing page content from metadata. Existing page title/order
  changes may be restored only when the operation can preserve the current
  page documents and revisions; otherwise mark that entry non-restorable with
  a clear explanation.
- Record a new audit entry for a successful restore, refresh the project and
  history view, and notify other open clients through the existing project
  update flow. Keep the selected historical entry unchanged.
- Show an accessible confirmation and actionable error feedback. Disable
  restore controls while the request is pending.

## Acceptance criteria

- [ ] Eligible project history entries expose a clearly named „Wiederherstellen“
      action, consistent with task history; ineligible entries explain why the
      action is unavailable.
- [ ] Confirmation identifies the selected revision/date and warns that its
      recorded project fields will replace their current values.
- [ ] Restore applies the selected revision atomically to the same project ID,
      appends a new audit record, and updates the open project and history list.
- [ ] Authorization is enforced by the server for viewers, editors and owners;
      owner-only lifecycle fields cannot be restored by an editor, and mixed
      entries are all-or-nothing.
- [ ] Existing delta-only history is restored only when a complete prior state
      can be reconstructed safely; other entries remain readable and clearly
      unavailable for restore.
- [ ] Page metadata restoration never invents or overwrites page body content;
      project membership, tasks and comments remain unchanged.
- [ ] Regression tests cover restore success, missing/stale history IDs,
      authorization, legacy eligibility, lifecycle state, page metadata safety,
      audit logging, notification and UI error/pending behavior.
- [ ] Focused project history UI and API tests, architecture checks and
      `git diff --check` pass.

## Implementation progress

- [ ] Define and test project-history snapshot reconstruction and legacy
      eligibility before adding the restore UI.
- [ ] Add transactional restore and role checks using the existing project
      authorization policy.
- [ ] Add the project history action, confirmation, pending/error feedback and
      refresh behavior.
- [ ] Add focused API and UI regression coverage; review the full diff against
      the task-history flow and project/page lifecycle boundaries.
