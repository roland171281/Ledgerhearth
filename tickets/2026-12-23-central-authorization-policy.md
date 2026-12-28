# Central Authorization Policy and Enforced Resource Permissions

Status: IN PROGRESS — the system/project/task policy-function matrix, current-document typed-link projections, and actor/resource-bound preservation tokens are implemented. The full local test suite and focused strict C8 for the new service pass; the aggregate strict coverage rerun, remaining revocation-race cells, and their PostgreSQL 17 execution remain open. The PostgreSQL 17 CI job is required on `main` and passed for `edaeb78`. Accepted policy decisions are recorded in [the decision reference](2026-12-23-central-authorization-policy-decisions.md).
Related: [Workspace & Policy Foundation](2026-12-18-workspace-policy-foundation.md).

## Problem

Authorization decisions are still split across policy services, routes, repositories, SQL predicates, and frontend role checks. This makes the same actor/resource/action combination vulnerable to inconsistent behavior and makes policy changes expensive to review.

## Goal

Keep one mandatory server-side policy as the source of truth for access decisions. Every protected operation should use a named action and resource, apply the same disclosure/error contract, and evaluate authorization atomically with protected mutations where practical. The UI may display server-provided capabilities; it is never a security boundary.

## Scope

- Define and maintain the actor/action/resource contract in the shared policy service.
- Require policy dependencies at repository construction; remove permissive access fallbacks.
- Route protected REST, store, repository, search, link, state, MCP and desktop-facing server operations through the same decisions or approved shared SQL predicates.
- Preserve the accepted distinction between task-owner rights and project-wide rights.
- Use the documented 401/403/404/400 behavior consistently, including no domain side effects on denial.
- Serialize revocation-sensitive writes using the documented lock order and prove relevant PostgreSQL contention cases.
- Return policy-derived capabilities to clients and remove conflicting frontend role inference.
- Keep named tests and focused coverage mapped to the policy decisions they exercise.

Detailed storage, migration, history, attachment-cache and trash-lifecycle requirements remain in the decision reference and are tracked separately in [Authorization lifecycle and compatibility follow-ups](2026-12-27-authorization-lifecycle-compatibility.md).

## Implemented slices

These commits are completed work and must not be reopened without a new defect or policy decision:

- `b7e1766`: project capabilities derived from shared policy; resource-free SSE refresh events and revocation closure were subsequently hardened.
- `13a5eaa`, `43b240d`: project lifecycle and member-management policy checks, locks, and API/PostgreSQL coverage.
- `9773350`, `75dae19`, `54e6811`: task owner/project invariants and membership-race handling.
- `3a1e0d3`, `b7c7e73`: active project-owner safeguard and audited operator remediation.
- `70db231`, `79ac23f`, `f8fc56e`: actor-scoped work-log policy actions and tests.
- `bbb36ca`, `744b09f`: project deletion preserves personal day extras; live restore ownership and no-side-effect checks.
- `272fbb2`: first-admin setup and automatic CLI admin-role selection serialize with user creation.
- Task comment create, update and delete now use distinct policy actions while preserving task-owner/editor access, author-only mutation, and parent-lock checks.
- Task editor read-only presentation now uses task capabilities computed from the shared policy, including the distinction between project-owner rights and actual task ownership.
- Task and project comment reads now have explicit policy actions and capability fields, alongside their separate create/update/delete decisions.
- Subtask create, update, delete and reorder now use distinct task-scoped policy actions while preserving the task write role matrix and parent-lock checks.
- Task assignment now names move, detach, transfer and owner-clear policy actions separately; returned task capabilities and overlay controls follow the corresponding server decisions.
- Work-log route preflight now uses the server-derived `worklog` capability; task role labels stay internal to capability calculation.
- Admin route access now delegates its cookie-and-admin-role decision to the shared policy as `system.admin.access`.
- Project page reads now use an explicit membership policy action and a `readPages` capability, including state projection.
- Project page repositories now require the shared policy and lock service directly for `project.pages.read` and `project.pages.write` decisions.
- Task history reads now enforce `task.history.read` at the repository boundary as well as through the REST route, under lifecycle and project locks shared with membership revocation.
- Live task-history restore now uses the owner-only `task.history.restore` action; its returned capability gates restore controls in the task overlay.
- Project-bound task creation and assignment now lock the destination before checking `project.read` and `project.editTasks` through the shared policy.
- Owner-only project fields now check `project.manage` through the shared policy after confirming `project.read` under the project lock.
- Project member management and share-candidate lookup now check `project.manage` through the shared policy after `project.read`.
- Task update and deletion now dispatch the named `task.edit` and `task.delete` actions directly from the repository after lifecycle locking.
- Link target resolution now requires the shared policy and explicitly authorizes task reads and project/page reads before returning target metadata.
- Comment, subtask and diary repositories reject truthy but non-callable authorization or lock dependencies at construction.
- The project repository now rejects incomplete shared-policy injection before exposing its protected methods.
- System, project, and task policy actions now share an executable actor-role matrix; MCP and REST route-family boundary cases are registered in the strict inventory.

## Remaining work

1. Complete deterministic deactivation/revocation races across every protected mutation class, then execute the PostgreSQL 17 suite. The suite now checks task creation, project-time association, and project description writes against membership removal or editor-role demotion; task deletion against account deactivation; and project- and task-bound attachment uploads against membership removal in both lock orders. Current-document/MCP typed-link projection and actor/resource-bound preservation for unchanged redacted saves are now covered. History/trash typed-link redaction, per-method unauthenticated route contracts, resource-specific denial assertions, resource-free SSE refresh, and non-revivable bearer tokens are also covered.
2. Keep migration/backfill, legacy attachment-cache transition, and grandfathered lifecycle compatibility work in the linked lifecycle follow-up; they are outside the remaining central-policy matrix cells.

## Acceptance criteria

- [x] One mandatory server-side policy defines the applicable actor/action/resource decisions.
- [x] Protected routes and store/repository entry points cannot bypass or silently omit that policy.
- [ ] Search, links, state, MCP and desktop-facing server paths return the same authorized projection as direct reads.
- [ ] Protected writes combine resource resolution, authorization and mutation under the documented locking rules.
- [x] UI capabilities come from server policy and do not determine authorization.
- [ ] Every applicable central-policy actor × action × resource × state cell has a named, executed assertion at its designated layer, including denial response shape, persisted side effects, and non-disclosure checks. The policy-function matrix and local full gate pass; remaining revocation-race cells and PostgreSQL contention execution remain open.
- [x] Every authorization module in the reviewed strict coverage manifest has 100% statements, branches, functions, and lines; the manifest inventories the policy decision regions and maps them to named tests.
- [x] The native C8 gate rejects an unvisited source and an uncovered branch; the focused and whole-application reports use the same fresh per-run data.
- [ ] Required deterministic PostgreSQL race tests prove real lock contention and assert final persisted state in both operation orders where both are applicable.
- [x] PostgreSQL 17 authorization tests are a required CI merge check, fail if the configured database is absent or not PostgreSQL 17+, and do not silently fall back to PGlite. GitHub branch protection requires `Tests (Node 22 + Chrome)` on `main`; the job uses the PostgreSQL 17 service and sets `AUTHORIZATION_DATABASE_URL`.
- [ ] Every original audit finding is resolved or explicitly documented as an accepted policy decision with regression coverage; no applicable case is skipped or excluded without review. The remaining matrix and lifecycle compatibility items are listed in their linked tickets.
- [x] Any intentional compatibility exception is documented and tested.
