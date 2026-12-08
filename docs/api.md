# HTTP API

Base URL: the myTODOs server, for example `http://127.0.0.1:3000`.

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
- `/healthz` is public.

## Authentication

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/auth/session` | Current session; `needsSetup` when no user exists |
| `POST` | `/api/auth/setup` | Create the first user; blocked after setup |
| `POST` | `/api/auth/login` | Login; sets the session cookie |
| `POST` | `/api/auth/logout` | Clear the session cookie |
| `POST` | `/api/auth/password` | Change password (authenticated) |
| `PATCH` | `/api/auth/preferences` | Update locale/theme/accent |
| `GET` | `/api/auth/tokens` | List API tokens (metadata only) |
| `POST` | `/api/auth/tokens` | Create an API token; raw value returned once |
| `DELETE` | `/api/auth/tokens/:id` | Revoke an API token |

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
curl -H "Authorization: Bearer $MYTODOS_API_TOKEN" \
  http://127.0.0.1:3000/api/state
```

## State and live sync

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/state` | Full task/day/tag state for the user |
| `GET` | `/api/events` | SSE stream of `data-changed` events |

`/api/events` is an authenticated `text/event-stream`:

```text
event: connected
data: {"clientId":"..."}

event: data-changed
data: {"reason":"update","ts":...}
```

Mutations from the same `X-Client-Id` are not echoed back to that client. With
Traefik, use `flushInterval: -1`.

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

## History and trash

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/tasks/:id/history` | Revision list |
| `POST` | `/api/tasks/:id/restore` | Restore a revision |
| `GET` | `/api/trash` | Deleted tasks |

## Diary

| Method | Path | Description |
|---|---|---|
| `PUT` | `/api/days/:date/notes` | Set day notes |
| `POST` | `/api/days/:date/extras` | Add an extra (work without a task) |
| `PATCH` | `/api/extras/:id` | Update an extra |
| `DELETE` | `/api/extras/:id` | Delete an extra |

`:date` is `YYYY-MM-DD`.

## Tags

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/tags` | Create a tag |
| `PATCH` | `/api/tags/:name` | Rename or merge |
| `DELETE` | `/api/tags/:name` | Delete a tag |

## Attachments

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/attachments` | Upload base64 image (JSON body) |
| `GET` | `/api/attachments/:id` | Download image (user-scoped) |

Upload body:

```json
{ "mime": "image/png", "base64": "iVBORw0..." }
```

Limits: 15 MB JSON body (~10 MB image), image MIME types only. Downloads are
served with `Content-Security-Policy: default-src 'none'; sandbox`.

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
| `RATE_LIMITED` | 429 | Too many login/setup attempts |
| `NOT_FOUND` | 404 | Resource not found or not owned |
| `VALIDATION_ERROR` | 400 | Invalid field/value |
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
