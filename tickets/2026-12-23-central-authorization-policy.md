# Central Authorization Policy and Consistent Resource Permissions

Status: DRAFT (2026-12-23) — audit findings captured; policy decisions and implementation phases need review.
Related: [Workspace & Policy Foundation](2026-12-18-workspace-policy-foundation.md).

## Problem

Authorization is split across `server/services/project-access.js`, route handlers, repositories, SQL predicates, and frontend role checks. Similar operations can consequently apply different rules to the same resource.

The concrete image-upload failure exposed this mismatch. The task `Klaus will FEMFAT BETA` is owned by Roland and belongs to project `test`, where Roland is a viewer. The task policy resolves Roland as the task owner, so task-note editing is allowed. The attachment route originally checked only the project role and rejected the image upload. A targeted fix now passes `taskId` and permits upload to an editable task in that project, but the wider policy audit found that this exception is not yet a unified authorization model.

Audit report: `/tmp/hosting-auth-audit-task_780ed762590f.md` (read-only audit by Terra, 2026-12-23).

## Goal

Establish one server-side authorization policy as the source of truth for resource access. Routes, stores, repositories, search, links, and MCP-facing APIs must use the same policy decisions for the same actor, action, and resource.

Keep authorization decisions close to the data operation: resource lookup, permission evaluation, and mutation should happen atomically where practical. The frontend may receive capabilities for presentation, but never acts as a security boundary.

## Audit Findings

1. **Task restore can expose or alter personal work logs.** Restore selects history snapshots by task and revision, although revisions are actor-local and may collide. It can restore another actor's `workDays`/`workHours`, disclose them, and assign those values to the restoring user. A task owner who is a project viewer can also have the project association cleared during restore.
2. **Task owner and project changes do not validate the final state together.** Owner eligibility can be checked against the old project rather than the destination. Moving an assigned task can leave its owner outside the destination project; detached tasks may allow an arbitrary existing user as owner.
3. **Comment update/delete can outlive access.** Existing comment authors may still edit or delete comments after demotion or removal because those operations check authorship without consistently checking current access to the parent task or project.
4. **Attachment scope is ambiguous and inconsistent.** The current task upload exception is conditional on project-viewer role and a matching editable task. It does not persist `taskId`, so the resulting attachment is project-wide. Project editors can submit an invalid or mismatched task ID. Upload and download behavior also differs for task owners without current project membership, and authorization is checked separately from insertion.
5. **UI and backend capabilities differ.** Some UI controls disable actions the backend allows, or offer recipients the backend rejects. Project descriptions/pages and task notes also use different role rules; this must be explicit and consistent with policy.
6. **Checks are duplicated or only enforced at routes.** Examples include state/search/link SQL predicates, project repository role checks, page access resolution, comment and attachment repositories, and history/work-log store methods that assume the route already authorized the request. Optional access dependencies in subtask/comment repositories can also produce unsafe fallback behavior if instantiated incorrectly.
7. **History visibility needs a defined policy.** Current readers may see revisions from before they gained access. Search/backlinks use current access checks, but can include project metadata with an owned task whose project is no longer readable. Project member role changes/removals also have non-atomic last-owner checks.

## Proposed Policy Model

Add a mandatory injected policy service, building on `project-access.js` rather than maintaining parallel role logic. Define permissions in terms of actor, action, and resource, for example:

```js
authorize(tx, {
  userId,
  action: 'task.edit',
  resource: { type: 'task', id: taskId },
});
```

The policy should resolve the resource and parent scope, return a stable capability set or throw a standard 403/404 `HttpError`, and support shared SQL predicates for bulk read paths. Resource-specific policy includes project, task, subtask, page, comment, history, work log, attachment, search, and link access.

Keep the distinction between project permissions and task-owner permissions explicit. A project viewer who owns a task may edit that task if policy says so; that permission must not implicitly grant arbitrary project-wide writes. Attachments need a deliberate scope: personal, task-bound, project-wide, or page-bound, with download and revocation rules matching the chosen scope.

## Decisions to Make

1. Should an attachment inserted in a task note be task-scoped, or visible to all project members? How should access change if the task owner or project membership changes?
2. Can an owner who is a project viewer restore task revisions? If yes, must restore preserve the current project association and only restore that actor's personal work-log fields?
3. Should task history show all prior revisions to every current reader, or should visibility follow access at the time of each revision?
4. Which task owner/project transfer combinations are valid? Define the final-state rule for detached tasks, project moves, and owner transfers together.
5. Which permissions should project editors have for project descriptions/pages and project-wide attachments? Align UI and API behavior.

## Implementation Phases

### Phase 1 — Policy Inventory and Contract

- Enumerate every protected operation and current route/store/repository check.
- Define the actor/action/resource matrix and the decisions above.
- Define policy return types, error behavior, and shared SQL predicates.
- Make access dependencies mandatory; remove permissive optional fallbacks.

### Phase 2 — Central Policy Enforcement

- Route store and service entry points through the policy service, not only HTTP handlers.
- Put parent lookup, permission evaluation, and mutation in one transaction where feasible.
- Replace duplicated checks in task/project/page/comment/history/attachment/work-log repositories.
- Make search and link visibility use the same central predicate as direct reads.
- Return capabilities to the frontend and remove conflicting role inference there.

### Phase 3 — Data and History Safety

- Enforce project/owner invariants against the final task state.
- Bind attachments to the selected scope and enforce matching read, upload, download, and revocation rules.
- Resolve history snapshot identity and protect actor-private work-log data on list and restore.
- Make last-owner membership updates atomic.

### Phase 4 — Regression Coverage and Migration Cleanup

- Add cross-path parity tests for REST, store entry points, state, search, links, and MCP.
- Remove obsolete role checks and document remaining intentional differences.

## Tests

- Project owner/editor/viewer and task-owner combinations for task note, subtask, assignment, delete, restore, and every image insertion route (file picker, paste/drop, screenshot).
- Attachment tests for missing, invalid, cross-project, mismatched, and omitted `taskId`; verify upload and download after role changes, task transfer, and project removal.
- Comment author after demotion/removal, and non-author editor/viewer behavior.
- Restore tests with multiple actors and overlapping revision numbers; verify private work logs remain private and the project association is preserved.
- Task move + owner transfer tests covering destination membership, detached tasks, and rejected final states.
- Cross-path parity tests for API/store/state/search/backlinks/MCP and page authorization.
- Concurrent membership changes cannot remove/demote all project owners.
- UI capability tests match backend policy without relying on client-side controls for security.

## Acceptance Criteria

- [ ] One mandatory server-side policy defines access for each actor/action/resource combination.
- [ ] Routes, stores, repositories, search, links, and MCP-facing operations use the same policy contract.
- [ ] Resource lookup, authorization, and mutation cannot be split into a time-of-check/time-of-use gap for protected writes.
- [ ] Task-specific permissions do not accidentally grant project-wide permissions.
- [ ] History and work-log visibility/restore rules are explicit and covered by tests.
- [ ] Ownership/project changes validate the final resource state.
- [ ] UI capabilities reflect server policy; removing or bypassing UI controls cannot bypass authorization.
- [ ] All audit findings are resolved or documented as accepted policy decisions with regression coverage.
