# HTTP API

Base URL: the Ledgerhearth server, for example `http://127.0.0.1:3000`.

The API is used by the web UI, Electron, and MCP. It is JSON over HTTP, with
session cookies for the UI and bearer tokens for MCP/scripts.

## Conventions

- Request/response bodies are JSON (`Content-Type: application/json`).
- Authenticated UI requests send the session cookie.
- Scripts/MCP send `Authorization: Bearer mtd_...`.
- Mutating UI requests send `X-Client-Id` so SSE can exclude the originating
  client from its own change echo.
- Successful responses are endpoint-specific.
- Errors are:

```json
{ "error": "Human-readable German message", "code": "STABLE_CODE" }
```

- JSON responses use `Cache-Control: no-store`.
- `/healthz` and `/api/version` are public.

## Version

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/version` | App/build/schema metadata; no authentication |

```json
{
  "appVersion": "1.7.0",
  "recordedAppVersion": "1.7.0",
  "recordedCommit": "abc1234",
  "recordedBuildTime": "2026-12-09T20:00:00.000Z",
  "commit": "abc1234",
  "buildTime": "2026-12-09T20:00:00.000Z",
  "schemaVersion": "024",
  "schemaVersionId": "024_project_description_attachments",
  "latestSchemaVersion": "024",
  "latestSchemaVersionId": "024_project_description_attachments",
  "minCompatibleSchema": "001",
  "database": "pglite",
  "compatible": true
}
```

`schemaVersion` is the version actually recorded by the migrator. If that row
is missing, `schemaVersion`, `schemaVersionId` and `compatible` are `null`
rather than pretending the app schema is the database schema.
`minCompatibleSchema` is the oldest schema this app can migrate from, not the
current one. The response contains no secrets or configuration. The app refuses
to start when the database schema is newer than the app supports.

## Authentication

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/auth/session` | Current session; `needsSetup` when no user exists |
| `POST` | `/api/auth/setup` | Create the first user (admin); blocked after setup |
| `POST` | `/api/auth/login` | Login; sets the session cookie |
| `POST` | `/api/auth/logout` | Clear the session cookie |
| `POST` | `/api/auth/logout-all` | Revoke all sessions, including the current one |
| `POST` | `/api/auth/password` | Change password (authenticated); returns a fresh session cookie |
| `PATCH` | `/api/auth/preferences` | Update locale/theme/accent/font size |
| `GET` | `/api/auth/tokens` | List API tokens (metadata only) |
| `POST` | `/api/auth/tokens` | Create an API token; raw value returned once |
| `DELETE` | `/api/auth/tokens/:id` | Revoke an API token |

`theme` accepts `light`, `dark`, `warm`, `nord`, `ozean`, `wald`,
`mitternacht`, `rose` or `contrast`; an empty value
means "no explicit choice" and keeps the local preference. `font_size` accepts
`small`, `normal`, `large` or `xlarge`.

Example login:

```sh
curl -i -c cookies.txt \
  -H 'Content-Type: application/json' \
  -d '{"username":"roland","password":"..."}' \
  http://127.0.0.1:3000/api/auth/login
```

Authenticated request:

```sh
curl -b cookies.txt http://127.0.0.1:3000/api/state
```

Bearer request:

```sh
curl -H "Authorization: Bearer $LEDGERHEARTH_API_TOKEN" \
  http://127.0.0.1:3000/api/state
```

## Administration

Admin routes require a **cookie session** with `role = "admin"`. Bearer/MCP
tokens are rejected even when they belong to an admin.

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/admin/users` | List active users (`?includeDeleted=1` includes soft-deleted) |
| `POST` | `/api/admin/users` | Create a local member with a temporary password |
| `PATCH` | `/api/admin/users/:id` | Change `role` and/or `isActive` |
| `POST` | `/api/admin/users/:id/password-reset` | Set a temporary password; forces a change on next login |
| `POST` | `/api/admin/users/:id/sessions/revoke` | Revoke all sessions for a user |
| `GET` | `/api/admin/users/:id/tokens` | List a user's API tokens (metadata only) |
| `POST` | `/api/admin/users/:id/tokens/revoke` | Revoke all API tokens for a user |
| `DELETE` | `/api/admin/users/:id` | Soft-delete and anonymize a user; tasks/history are preserved |
| `GET` | `/api/admin/audit` | Recent administrative audit entries (`?limit=100`) |
| `GET` | `/api/admin/system` | Version, cached update state, last backup/upgrade, upgrade commands |
| `POST` | `/api/admin/system/update-check` | Check GitHub Releases/tags; returns the update state |
| `PATCH` | `/api/admin/system/settings` | Change the backup directory (`backupDir`) |
| `POST` | `/api/admin/system/backup` | Create a manual backup (password + `X-MyTODOS-Confirm: backup`) |
| `GET` | `/api/admin/system/backup` | Status of the current/last backup job |
| `POST` | `/api/admin/system/upgrade` | Start one fixed upgrade job (password + `X-MyTODOS-Confirm: upgrade`) |
| `GET` | `/api/admin/system/upgrade` | Status of the current/last host upgrade job |

`GET /api/admin/system` never contacts GitHub. The explicit
`POST /api/admin/system/update-check` does, with a short cache and fail-silent
error handling. Set `LEDGERHEARTH_UPDATE_CHECK=off` to disable outbound checks,
and `LEDGERHEARTH_UPDATE_REPO=owner/repo` to use a fork. Their `MYTODOS_*` aliases
remain supported. The response contains release
notes and the exact host upgrade command; the web app never executes it.

One-click upgrades are opt-in. `POST /api/admin/system/upgrade` requires the
admin's current password, `X-MyTODOS-Confirm: upgrade`, the database-matching
mode (`local` for PGlite, `podman` for PostgreSQL), and a validated release tag.
It talks only to the loopback helper configured with
`LEDGERHEARTH_UPGRADE_HELPER_URL`/`LEDGERHEARTH_UPGRADE_HELPER_TOKEN`. Their
`MYTODOS_*` aliases remain supported. Without that helper it returns
`503 UPGRADE_HELPER_DISABLED`; the command-only workflow remains
available.

The first setup user is an admin. The last active admin cannot be demoted,
deactivated, or deleted. Admins cannot deactivate, delete, or demote themselves.
Deactivating or soft-deleting a project owner returns `409 PROJECT_LAST_OWNER`
when any affected project would have no other active owner. Membership and owner
role changes use the same active-owner rule.
Users created or reset by an admin have `must_change_password=true`; until they
change it, protected API routes return `403 PASSWORD_CHANGE_REQUIRED`.

## State and live sync

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/state` | Full task/day/tag/project state for the user |
| `GET` | `/api/events` | SSE stream of `data-changed` events |

Refresh events contain only a timestamp and no resource or mutation details.
The server closes a user's active streams after account deactivation,
soft-deletion, password changes, or session/token revocation. Clients must
reconnect with a valid current session or token.

Project comments in `/api/state` include `canEdit`, which is true only for the
comment's author while they currently have owner/editor access. Viewers may add
comments, but cannot edit or delete them.

`/api/events` is an authenticated `text/event-stream`:

```text
event: connected
data: {"clientId":"..."}

event: data-changed
data: {"reason":"update","ts":...}
```

Mutations from the same `X-Client-Id` are not echoed back to that client. With
Traefik, use `flushInterval: -1`.

## Internal links

Internal rich-text links use `#task-<id>`, `#project-<id>` and `#page-<id>`.
The document remains authoritative; these read endpoints query the derived,
ACL-filtered link index. New or changed links are written through the normal
task/project/page endpoints, not through a separate link-mutation endpoint.

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/link-targets?q=&types=task,project,project_page&limit=20` | Search readable link targets |
| `GET` | `/api/link-targets/resolve?type=&id=` | Resolve one readable target, including its project context |
| `GET` | `/api/links?fromType=&fromId=` | List visible forward links of a source |
| `GET` | `/api/links/backlinks?toType=&toId=` | List visible backlinks with source title and excerpt |

Object types are `task`, `project` and `project_page`. Inaccessible or missing
objects return `404` and are omitted from lists without leaking existence.

## Unified search

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/search?q=&types=task,project_page&projectId=&limit=20&offset=0` | Search readable tasks, task comments, day notes, projects, project pages and project comments |

`q` must contain 1–200 characters. Words are combined with AND; each word can
match a prefix, so `Griechen` also finds `Griechenland`. `types` is optional and accepts the six
source types shown above; `projectId` scopes results to a project. `limit` is
1–50 and `offset` is 0–1000. Results are ordered by full-text rank, then update
time and source identity, and contain a plain-text snippet plus `id`, `type`,
`projectId`, `projectName`, `taskId`, `workDate` and `updatedAt`. The response
also includes exact per-source `counts` for the query and project scope. Access
is checked against current task ownership and project membership; inaccessible
content is omitted from both results and counts.

## Tasks

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/tasks` | Create a task |
| `GET` | `/api/tasks/:id` | Get a task with nested data |
| `PATCH` | `/api/tasks/:id` | Update fields |
| `DELETE` | `/api/tasks/:id` | Delete (moves to trash) |
| `POST` | `/api/tasks/:id/subtasks` | Add a subtask |
| `PUT` | `/api/tasks/:id/subtasks/reorder` | Reorder subtasks |
| `PATCH` | `/api/subtasks/:id` | Update a subtask |
| `DELETE` | `/api/subtasks/:id` | Delete a subtask |
| `POST` | `/api/tasks/:id/comments` | Add a journal comment |
| `PATCH` | `/api/comments/:id` | Edit a comment (`{ text }`) |
| `DELETE` | `/api/comments/:id` | Delete a comment |
| `PUT` | `/api/tasks/:id/work/:date` | Set work hours for a day |
| `DELETE` | `/api/tasks/:id/work/:date` | Remove a work day |

Task fields include `title`, `list`, `done`, `completedAt`, `waitingFor`, `due`,
`note`, `priority`, `prevList`, `tags`, and nested `subtasks`/`comments`/
`workDays`/`workHours`.

`due` is a date-only deadline (`YYYY-MM-DD`), evaluated in the user's local
calendar. It is **not** a reminder: there is no time of day and no scheduler.
The UI derives relative labels (overdue, today, tomorrow, next seven days,
later) from this field; reminders are a separate concept.

Create example:

```sh
curl -b cookies.txt \
  -H 'Content-Type: application/json' \
  -d '{"title":"Write docs","list":"inbox","priority":3,"tags":["docs"]}' \
  http://127.0.0.1:3000/api/tasks
```

## Projects

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/projects` | Projects with derived open/done counts |
| `POST` | `/api/projects` | Create a project (`{ name, color?, icon?, description? }`) |
| `GET` | `/api/projects/:id` | Project detail with counts |
| `PATCH` | `/api/projects/:id` | Owners may update name/color/icon/description/sort order; editors may update only `description`; mixed editor patches are rejected atomically (`403 PROJECT_FORBIDDEN`); nonmembers receive 404 |
| `DELETE` | `/api/projects/:id` | Delete; tasks are detached; owner only, nonmembers 404 and readable viewers 403 |
| `POST` | `/api/projects/:id/complete` | Complete with zero open tasks; `409 PROJECT_HAS_OPEN_TASKS` otherwise; owner only, nonmembers 404 and readable viewers 403 |
| `POST` | `/api/projects/:id/reopen` | Reopen a completed/archived project; owner only, nonmembers 404 and readable viewers 403 |
| `POST` | `/api/projects/:id/archive` | Archive an active/completed project; owner only, nonmembers 404 and readable viewers 403 |
| `POST` | `/api/projects/:id/comments` | Add a project comment (`{ text }`); any current member, including viewers, may create |
| `PATCH` | `/api/project-comments/:id` | Edit your own project comment (`{ text }`); requires current owner/editor access, otherwise `403 FORBIDDEN` for readable projects |
| `DELETE` | `/api/project-comments/:id` | Delete your own project comment; requires current owner/editor access, otherwise `403 FORBIDDEN` for readable projects |
| `GET` | `/api/projects/:id/history` | Project change history |
| `GET` | `/api/projects/:id/members` | Project members and roles |
| `GET` | `/api/projects/:id/share-candidates` | Active users not yet in the project; owner only, nonmembers 404 and readable viewers 403 |
| `POST` | `/api/projects/:id/members` | Add member (`{username, role}`); owner only, nonmembers 404 and readable viewers 403 |
| `PATCH` | `/api/projects/:id/members/:userId` | Change member role; owner only, nonmembers 404 and readable viewers 403 |
| `DELETE` | `/api/projects/:id/members/:userId` | Remove member; owner only, nonmembers 404 and readable viewers 403 |
| `GET` | `/api/projects/:id/pages` | Optional pages; members read. Each page includes `content`, `contentFormat` (`html`\|`blocks`), `doc` (when blocks), `revision`, `position`, `updatedAt`, `updatedBy` |
| `POST` | `/api/projects/:id/pages` | Create a page (`{ title?, content? }` or `{ title?, markdown? \| doc? }`); owner/editor. Sending `markdown`/`doc` stores `blocks` (Markdown supports LaTeX formulas and GFM pipe tables) |
| `GET` | `/api/project-pages/:id` | Read one page (same shape as list items); members read, non-members 404 |
| `PATCH` | `/api/project-pages/:id` | Update page (`title`, `position`, and either legacy `content` or `doc`/`markdown`; optional `expectedRevision`); owner/editor. Direct `content` writes on `blocks` pages are rejected (`400 VALIDATION_ERROR`); revision mismatch returns `409 REVISION_CONFLICT` with `currentRevision` |
| `DELETE` | `/api/project-pages/:id` | Delete page; owner/editor. Empty list returns to the single description |
| `PATCH` | `/api/projects/:id/pages/order` | Reorder pages (`{ ids }`); owner/editor. Duplicate or foreign page IDs return `400 VALIDATION_ERROR` without changing positions |

Document pages keep `projects.description` untouched. Existing HTML pages stay
`contentFormat: "html"` with `content` as their source of truth and `doc: null`.
Switch a page to `contentFormat: "blocks"` or send `doc`/`markdown` to opt in:
the server normalizes the Block-AST v1, assigns/preserves stable `blk_...` IDs
and derives `content` (HTML) in the same write path. `/api/state` keeps page
`content` for the existing editor and adds `contentFormat`, `revision` and
`updatedBy`. Block-AST v1 includes headings, lists, quotes, code, images,
formulas and `table` blocks (rows of inline content, optional header/caption/
column alignment). See
[ADR 0001](adr/0001-canonical-document-format.md) for the format contract.

Projects can have multiple owners, editors and viewers through
`project_members`. `projects.user_id` remains the creator for compatibility;
authorization uses membership roles. Tasks keep their creator in `user_id` and
carry `ownerId` for explicit ownership transfer. `/api/state` includes projects
with `role`, `capabilities`, `members` and nested `comments`; capabilities are
derived by the server policy (`read`, `readComments`, `readPages`, `editTasks`,
`manage`, `updateDescription` and `writePages`) for presentation and do not replace server-side checks.
Task objects also include policy-derived `capabilities` (`read`, `readComments`, `edit`,
`transfer`, `move`, `detach`, `clearOwner`, `delete`, `restoreHistory`, comment creation,
attachment upload, and work-log use). The task owner alone may detach and restore live
history revisions; project members with task-write access may move tasks, while owner
transfer and clearing follow the task assignment policy.
Comment update/delete controls are per-comment and require authorship as well
as parent write access; comments expose `canEdit` only to eligible authors.
The task overlay uses `capabilities.edit` for its read-only presentation state;
the server remains authoritative for every operation.
Project history is loaded on demand by the project window. Moving a task validates its final owner against
the active destination project in the same transaction. Project owners and
editors can transfer tasks to active members, including viewers. Only the task
owner can detach a project task; detached tasks cannot be newly transferred to
another user. Setting `ownerId` to `null` clears an explicit transfer and
returns ownership to the task creator, who must still be an active member of
the active project. A committed move or detach that removes the caller's access
returns `{ id, ok: true }` without returning the task projection.

## History and trash

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/tasks/:id/history` | Revision list |
| `POST` | `/api/tasks/:id/restore` | Restore a live revision by `historyId` (or legacy caller-scoped `rev`); trash restore must select the current delete record |
| `GET` | `/api/trash` | Deleted tasks |
| `DELETE` | `/api/trash/:id` | Permanently purge a task from trash (only the deleting actor) |

Task history is readable by current task readers. Requests without task read
access return `404 NOT_FOUND`, including direct store-level history reads.
History entries include a stable `id` and a dense `displayRev`. Actor-local
`rev` is returned when its number does not expose a filtered private
work-log-only revision; it is `null` for that actor's remaining entries when
necessary. A current task owner may restore an eligible visible live revision
from any actor by `historyId`; legacy `rev` is scoped to the requesting actor.
Trash restore accepts only the current delete record's `historyId` or its
legacy `rev`. Restore requests must provide exactly one selector; missing or
ambiguous selectors return `400 VALIDATION_ERROR`, and unavailable revisions
return `404 NOT_FOUND`. Delete records from before schema 020 are not eligible
for trash restore because their task lifecycle provenance cannot be verified.
Task deletion retains canonical work-log rows for every actor. Each actor sees
only their own rows as read-only historical diary entries while the task is in
trash; restore reattaches those rows without rewriting them. Explicit task IDs
remain reserved while delete history exists. Only the actor who created the
current delete record may permanently purge it. Purge removes that task's
history, every actor's retained work logs, and task-bound attachments. Older
attachments with a recorded `project_id` retain project scope. Other legacy
attachments without a verified resource binding are quarantined as unavailable
and left untouched until safely classified. Work logs already
removed by older cascading deletes cannot be recovered from snapshots. Trash
entries expose `purgeEligible` so clients can hide the action for other
readers; the endpoint still enforces the actor check independently.

## Diary

| Method | Path | Description |
|---|---|---|
| `PUT` | `/api/days/:date/notes` | Set day notes |
| `POST` | `/api/days/:date/extras` | Add an extra (work without a task) |
| `PATCH` | `/api/extras/:id` | Update an extra |
| `DELETE` | `/api/extras/:id` | Delete an extra |

`:date` is `YYYY-MM-DD`.
Extras belong to their creator. Linking or changing an extra's project requires
current project membership and is checked in the same transaction as the write.
After membership is removed, the creator still sees the personal title and hours,
but the unreadable project association is omitted from `/api/state`; the creator
may clear that historical association.

## Tags

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/tags` | Create a tag |
| `PATCH` | `/api/tags/:name` | Rename or merge |
| `DELETE` | `/api/tags/:name` | Delete a tag |

Task labels are stored on the task and shared with its current readers. Editing
them requires task write access. Personal registry rename, merge, or delete does
not rewrite labels already attached to shared tasks.

## Attachments

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/attachments` | Upload base64 image (JSON body) |
| `GET` | `/api/attachments/:id` | Download image when the attachment's personal, project or task scope permits access |

Upload body:

```json
{ "mime": "image/png", "base64": "iVBORw0...", "projectId": "optional", "taskId": "optional" }
```

Limits: 15 MB JSON body (~10 MB image), image MIME types only. Downloads are
served with `Content-Security-Policy: default-src 'none'; sandbox`. A task-bound
upload requires task edit access; its image follows that task through project
moves, Trash, restore, and permanent purge. Uploads without `taskId` are
project-wide or personal and are not removed by task purge. New downloads use
`Cache-Control: private, no-store`. A browser may retain an older response
served with the previous one-year immutable cache policy until that cached
response expires; the server cannot revoke an already warm browser cache.
Legacy attachment rows without a verified resource binding return `404`. The
upgrade rotates IDs for existing project-scoped attachments and rewrites stored
task, subtask, comment, project, diary, page and history references atomically.
Unbound rows remain
quarantined until classified. A browser may retain an older response already
in its cache until the former cache lifetime expires.

## Health

| Method | Path | Description |
|---|---|---|
| `GET`/`HEAD` | `/healthz` | `{"ok":true,"db":"pg"}` or `"pglite"` |

No authentication required.

## Error codes

| Code | Typical status | Meaning |
|---|---|---|
| `AUTH_REQUIRED` | 401 | No valid session/token |
| `INVALID_CREDENTIALS` | 401 | Wrong username/password |
| `SETUP_ALREADY_DONE` | 403 | First user already exists |
| `FORBIDDEN` | 403 | The authenticated actor lacks the required capability on a readable resource |
| `LAST_ADMIN` | 400 | The last active admin cannot be removed |
| `SELF_ACTION_FORBIDDEN` | 400 | Action not allowed on the current account |
| `USER_EXISTS` | 400 | Username already exists |
| `USER_INACTIVE` | 401/403/409 | User is deactivated or cannot be assigned as a project owner |
| `PROJECT_LAST_OWNER` | 409 | Account or membership change would leave a project without an active owner |
| `PASSWORD_CHANGE_REQUIRED` | 403 | Temporary password must be changed first |
| `RATE_LIMITED` | 429 | Too many login/setup attempts |
| `NOT_FOUND` | 404 | Resource not found or not owned |
| `VALIDATION_ERROR` | 400 | Invalid field/value |
| `TASK_ID_RESERVED` | 409 | Explicit task ID belongs to a retained deleted-task lifecycle |
| `REVISION_CONFLICT` | 409 | `expectedRevision` does not match the current page revision; response includes `currentRevision` |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | Unsupported upload type |
| `PAYLOAD_TOO_LARGE` | 413 | Request body too large |
| `INVALID_JSON` | 400 | Malformed JSON body |
| `INTERNAL_ERROR` | 500 | Unexpected server error |

## Notes

- There is no OpenAPI document yet; this page is the canonical endpoint reference.
- Add new endpoints to the relevant `server/routes/*.js` module and update this
  page.
- The UI localizes errors from `code`; the `error` text is a fallback for older
  clients.
