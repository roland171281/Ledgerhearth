# Architecture

Ledgerhearth is a multi-user web application with three clients (browser, Electron,
MCP) and one HTTP/PostgreSQL backend. The frontend has no build step: the
browser loads native ES modules directly from `public/`.

## System overview

```text
Browser ───────────────┐
Electron (thin client) ─┼── HTTPS/HTTP ──> Traefik (optional) ──> Node HTTP server
MCP client ──stdio/HTTP──┘                         │
                                                  ▼
                                      routes -> store facade
                                                  │
                                      services + repositories
                                                  │
                                           PostgreSQL / PGlite
                                                  │
                                           SSE hub -> clients
```

- **Browser/Electron** use the same web UI. Electron only adds a native window,
  clipboard/screenshot IPC, and the server-connect dialog.
- **MCP** supports local stdio and a remote Streamable HTTP endpoint (`/mcp`).
  Both talk to the REST API with a per-user bearer token.
- **PostgreSQL** is used in production; local development uses embedded PGlite
  when `DATABASE_URL` is unset.
- **SSE** (`/api/events`) pushes `data-changed` notifications to open clients.

## Repository layout

```text
server/
  app.js                  HTTP server, middleware, route dispatch, error mapping
  index.js                process entry point, migrations, bootstrap user
  version.js              app/build/schema metadata and /api/version contract
  router.js               static serving from public/ (MIME, ETag, traversal guard)
  http.js                 JSON responses, body parsing, security headers
  errors.js               HttpError + stable error codes
  domain.js               lists, validation, ID/date/tag/priority helpers
  store.js                facade that composes repositories
  repositories/           SQL access (user, task, subtask, comment, diary,
                          tag, project, project journal, project access, history, attachment, pages)
  services/               pure domain logic (history diffs, SSE hub,
                          documents/ Block-AST schema + HTML/Markdown converters)
  routes/                 HTTP route modules
  auth/                   password, session, middleware, rate-limit
  db/                     pg/PGlite adapter, migrator, SQL migrations
                          (app_meta records schema_version/app_version)

public/
  index.html              static shell
  js/main.js              app bootstrap/state/wiring (≤300 lines)
  js/app/                 data loading/tag registry, shortcuts/palette, init
  js/core/                api, i18n, format, dates, icons, sort, prefs,
                          history-diff, task-store, today, state
  js/components/          sidebar, task-row, filter-bar, drag-drop, tooltip,
                          tag-editor, modals, account, pages-editor
  js/components/rich-editor/  editor feature modules (paste, math, tables,
                          images, menus, wiring, screenshots)
  js/views/               list, overview, day, week, tags, project views and
                          decomposed overlay/task-overlay/day modules
  locales/                de.js (source keys), en.js
  styles/                 main.css + layer partials under tokens/, layout/,
                          components/, views/, overlays/ (all wrapped in @layer)

desktop/                  Electron main/ipc/window/config/preload/connect
mcp/                      MCP client, tools, stdio + Streamable HTTP server
tests/                    unit, API, migration, static, E2E, desktop smoke
  architecture.test.js    size ratchet, ESM import graph, static serving, CSS layer contract
  architecture.baseline.json  legacy baseline (currently empty; new files must obey limits)
  helpers/e2e-ui.js       shared Playwright/withPage/auth/task/editor helpers
```

## Server layers

### Request flow

1. `server/index.js` creates the database adapter and runs migrations.
2. `server/app.js` creates the store, auth manager, SSE hub, and route modules.
3. Each request goes through:
   - security headers (`nosniff`, `Referrer-Policy`, `X-Frame-Options`)
   - static file serving from `public/` (GET/HEAD only)
   - `/healthz` and `/api/version` (no auth)
   - public auth routes (`/api/auth/session`, setup, login, logout)
   - authentication for all other `/api/*` routes
   - route modules in order until one handles the request
4. Errors are mapped to `{ error, code }`; only `HttpError` carries a specific
   status, everything else becomes `500 INTERNAL_ERROR`.

### Store facade

`server/store.js` composes repositories into one object used by routes, scripts,
and tests:

```js
const store = createStore(db);
```

`composeStoreParts()` rejects duplicate method names at startup. Repositories own
SQL; services own pure rules (history diffing/coalescing, SSE fan-out). The
facade deliberately keeps a stable method surface so route and test code does not
need to know about repository composition.

### Authentication

- `auth/password.js`: scrypt hashing/verification, API-token generation/hashing.
- `auth/session.js`: signed HMAC session values, cookie formatting, Secure
  detection, cookie parsing.
- `auth/middleware.js`: `createAuthManager()` resolves either a bearer token or a
  session cookie to `{ user, authType }`.
- `auth/rate-limit.js`: in-memory sliding-window limiter for setup/login.
- `auth.js`: compatibility facade re-exporting the modules above.

Bearer tokens are stored hashed; the raw value is shown once. Session cookies
are `HttpOnly`, `SameSite=Lax`, and only `Secure` when appropriate. See
[security.md](security.md).

### Database and migrations

`db/client.js` chooses `pg.Pool` when `DATABASE_URL` is set, otherwise PGlite.
`db/migrator.js` applies `db/migrations/*.sql` in order and records IDs in
`schema_migrations`. Each migration and its marker insert run in one
transaction. `002_priority_invert` is not idempotent, so the transaction and
marker handling are essential.

Adding a migration also requires updating the expected migration list in
`tests/db.migrator.test.js`.

### Live sync (SSE)

`services/sse-hub.js` keeps a set of clients per user ID.

- `GET /api/events` opens the stream (authenticated).
- Mutating routes call `ctx.notify(reason)`.
- The hub broadcasts `data-changed` to the same user's clients, excluding the
  client that caused the change via `X-Client-Id`.
- A heartbeat comment every 25 seconds keeps proxies from closing idle streams.

With Traefik, `responseForwarding.flushInterval: -1` is required so events are
not buffered.

## Frontend layers

`public/js/main.js` is the composition root:

- holds app state (`data`, `view`, filters)
- creates the task store, views, and components
- dispatches `render()` based on the current view
- owns bootstrap/login and external-change handling

Modules receive their dependencies through factories (`createXView({...})`)
instead of reading globals. Shared API access is imported from
`core/api.js`; there is no `window.api` global.

### State and domain

- `core/task-store.js`: mutation queue, drafts, task CRUD helpers, work logs,
  comments, completion state.
- `core/prefs.js`: theme, accent color, locale synchronization.
- `core/themes.js`: curated theme registry (Hell, Dunkel, Warm, Nord, Ozean,
  Wald, Mitternacht, Rosé, Hoher Kontrast) with mode and preview colors for the
  settings UI.
- `styles/tokens.css`: semantic theme contract for surfaces, text, calendar
  stripes, category/icon colors, shadows and overlays.
- `core/font-size.js`: font-size registry and the central `--font-scale`
  multiplier used by all text styles.
- `core/sort.js`: per-view sort state and sort pills.
- `core/today.js`: pure derivation of the HEUTE groups (overdue, due today,
  working, worked today) from the task snapshot; no stored Today list.
- `core/due-date.js`: pure due-date classification and labels (overdue, today,
  tomorrow, next seven days, later) using date-only UTC day numbers; no
  timestamp or timezone drift.
- `components/admin-users.js`: admin user management modal (roles, lifecycle,
  password resets, sessions/tokens, audit).
- `components/due-badge.js`: shared badge for list rows, OVERVIEW board cards
  and HEUTE rows (compact date in HEUTE, full relative label elsewhere).
- `core/state.js`: small shared UI state (for example collapsed day cards).
- `main.js`: current view, filters, loaded data, render dispatch.
- `routes/admin-routes.js`: cookie-only admin API; user lifecycle, session/token
  revocation and audit. `repositories/audit-repo.js` owns the audit trail.

### Views

Views render a complete main area and own their DOM event wiring:

- `list-view.js`: list header, search, filter bar, sort, task rows
- `overview-view.js`: board/list toggle, Kanban columns, tooltip
- `task-overlay.js`: task detail, fields, subtasks, comments, history, trash
- `day-view.js`, `week-view.js`: day and week/month time views.
  For today, `day-view.js` renders the HEUTE cockpit: one grouped AUFGABEN card,
  extras, notes (maximizable into an overlay), and collapsed completed tasks.
- `tags-view.js`: tag registry admin

### Components

Reusable pieces with injected dependencies:

- `task-row.js`, `filter-bar.js`, `drag-drop.js`, `drag-state.js`
- `sidebar.js`, `tag-editor.js`, `rich-editor.js`, `modals.js`
- `tooltip.js`, `account.js`

`rich-editor.js` handles contenteditable formatting, checklists, links, images,
tables (insert/edit bar, HTML and Markdown paste), clipboard paste, and screenshots.

## Electron desktop

`desktop/main.js` starts Electron and registers IPC. `desktop/window.js` creates
the window, stores bounds, and restricts navigation to the configured server
origin. `desktop/preload.js` exposes a narrow `window.electronBridge` API
(external links, clipboard image, screenshot launcher, titlebar overlay, server
URL). `desktop/connect.html` is shown when no server URL is configured.

There is no local task database in the desktop client.

## MCP server

`mcp-server.js` is a compatibility entry point that loads `mcp/server.js` for
local **stdio** clients. `mcp/http.js` mounts the remote **Streamable HTTP**
endpoint at `POST /mcp` in the app server.

- `mcp/tools.js` defines and executes the shared tool set.
- `mcp/client.js` builds per-request REST clients; stdio uses the environment
  token, while `/mcp` uses the authenticated bearer token of that request.
- `mcp/http.js` uses the official MCP TypeScript SDK transport and a stateless
  per-request server instance.
- Remote MCP is bearer-only; cookies are rejected.
- Tool calls are rate-limited per user and logged as `[mcp] <user>: <tool>`.

MCP changes are normal API changes: they appear via SSE and are recorded in task
history with the actor suffix `(mcp)`.

## Error contract

Successful JSON responses use endpoint-specific shapes. Errors always use:

```json
{ "error": "Human-readable German message", "code": "STABLE_CODE" }
```

The stable `code` is used by the frontend i18n layer; the `error` text remains
for backwards compatibility. Codes live in `server/errors.js`.

## Design constraints

- **No frontend build step.** Keep ES modules loadable directly by the browser.
- **Single store facade.** Routes and tests keep using the same stable methods.
- **Pure services.** Diff/coalescing rules do not access the database.
- **English code comments, German UI source strings.** Translations live in
  `public/locales/`.
- **Security defaults.** Proxy headers are not trusted unless explicitly enabled.


## Architecture guardrails

`tests/architecture.test.js` enforces the structural rules in the normal test
suites, using the development-only Espree and PostCSS parsers for source checks:

- new JS/CSS files stay within their hard limits (JS 300, UI views 350, CSS
  and tests 400 lines); legacy oversized files may only shrink and the
  baseline is now empty,
- lines wholly covered by JavaScript or CSS comments do not count toward file
  size; blank lines and lines mixing code with comments still count,
- every new file has a module header and exported functions have JSDoc,
- the browser ESM import graph is acyclic, all modules are reachable from
  `main.js`/`index.html`, and static files are served with the correct
  Content-Type,
- every CSS partial stays inside its declared `@layer` block (`main.css`
  imports every partial; no unlayered tail rules),
- shared browser helpers live in `tests/helpers/` instead of being duplicated
  in E2E files.
