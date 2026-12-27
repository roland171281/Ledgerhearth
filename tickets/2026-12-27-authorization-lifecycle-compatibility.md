# Authorization Lifecycle and Compatibility Follow-ups

Status: BACKLOG — carries the storage, lifecycle and compatibility requirements that were accepted during the central authorization policy review but are independent of the shared policy-service contract.
Related: [Central Authorization Policy](2026-12-23-central-authorization-policy.md) and its [accepted decision reference](2026-12-23-central-authorization-policy-decisions.md).

## Scope

Track lifecycle-specific implementation and compatibility work separately from central policy wiring:

- **Attachments:** authoritative personal/task/project scope, legacy classification and quarantine, task-ID reservation, trash preview and purge, retired URL handling, and cached bytes created under the old immutable URL policy.
- **Task history and trash:** stable `historyId` selectors, actor-local revision display, current-delete-record binding, ownership-aware restore, task provenance, and preservation/purge of each actor's canonical work-log rows.
- **Private work-log projections:** actor-only values and diffs; detached diary entries retain personal date, hours and title but expose no inaccessible task/project identifiers or navigation metadata.
- **Data migrations:** task-scoped shared labels, legacy attachment/history classification, and any remaining backfill or quarantine recovery path.
- **Compatibility verification:** warm-cache browser/Electron behavior for retired attachment URLs and any remaining lifecycle projection parity across REST, state, search, history/trash and MCP.

## Already implemented; do not duplicate

Committed slices already implement task-bound attachment scope and purge behavior, attachment URL rotation/no-store behavior, task history/trash identity and restore rules, work-log tombstones, shared task-label migration, detached metadata projections, and project-linked day-extra preservation. Keep these changes; this follow-up records only remaining gaps.

## Remaining checks

- [ ] Compare the shipped lifecycle behavior against the accepted decisions in the reference and list only concrete unimplemented cases.
- [ ] Add warm-cache browser/Electron tests for attachment references issued before URL rotation, if that compatibility behavior is still required.
- [ ] Verify remaining history/trash and private work-log matrix cells across actor roles and restore paths; do not reconstruct work logs from snapshots.
- [ ] Verify migration/backfill and quarantine behavior against representative legacy data and document any operator-only recovery procedure.
- [ ] Close cross-path projection gaps for lifecycle data without adding authorization rules to this ticket's central-policy scope.

## Acceptance criteria

- [ ] Every remaining item names the data lifecycle and compatibility behavior it covers.
- [ ] Each migration or retention rule has persistence-level regression coverage.
- [ ] No lifecycle operation exposes another actor's private work-log values or inaccessible resource identifiers.
- [ ] Previously cached attachment bytes and fresh retired-URL requests have explicit, tested behavior.
