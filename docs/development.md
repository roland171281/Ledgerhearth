# Development

This guide covers conventions and the most common changes. For local setup and
tests, see [getting-started.md](getting-started.md). For the layer overview, see
[architecture.md](architecture.md).

## Conventions

- **No frontend build step.** `public/index.html` loads native ES modules.
  Do not add bundler-only syntax or a build dependency.
- **English code comments.** UI strings remain German source text and are
  translated through the gettext-style dictionaries.
- **Factory dependencies.** New views/components receive dependencies through a
  `createX({...})` factory; do not add new `window.*` globals.
- **Stable API errors.** Throw `HttpError(status, ERROR_CODES.*, message)` for
  expected failures. Never let arbitrary database errors become 400s.
- **Tests first for behavior changes.** Add or update the smallest test that
  would catch the regression.
- **No silent method collisions.** The store facade rejects duplicate method
  names at startup.

## Frontend: add a view

1. Create `public/js/views/my-view.js` exporting `createMyView({...})`.
2. Keep DOM rendering and event wiring inside the view.
3. Import pure helpers from `core/`, not from `main.js`.
4. Wire the factory in `main.js` and add a branch in `render()`.
5. Add the view container/IDs to `tests/ui.static.test.js` if they are part of
   the structural contract.
6. Add a browser E2E test for the primary user flow.

Example shape:

```js
export function createMyView({ getData, render, openTask }) {
  function renderMyView(main) {
    main.innerHTML = `...`;
    // attach listeners
  }
  return renderMyView;
}
```

## Frontend: add a component

1. Create `public/js/components/my-component.js`.
2. Export a factory; accept callbacks/state accessors instead of globals.
3. Import formatting/i18n/icon helpers from `core/`.
4. Prefer `data-testid` attributes for E2E-critical elements so tests are not
   coupled to translated labels.

## Backend: add an API route

1. Add the handler to the relevant `server/routes/*.js` module.
2. Return `true` when handled; unknown paths fall through to the next module.
3. Use `ctx.userId` for tenant scoping. Never trust a user ID from the body.
4. Use `readJsonBody`, `sendJson`, and `sendError`.
5. Put SQL in `server/repositories/`; put pure rules in `server/services/`.
6. Expose new repository methods through `server/store.js`.
7. Add API tests for success, validation, and tenant isolation.

Route order matters: public auth routes run before authentication; all other
`/api/*` routes run after authentication.

## Backend: add a migration

Migrations live in `server/db/migrations/` and are applied in filename order.
They may be SQL files or JavaScript modules when a data migration needs to
transform stored content with application code.

```text
006_my_change.sql
```

Requirements:

- Make it deterministic and, if possible, idempotent.
- A migration and its `schema_migrations` marker run in one transaction.
- Update the expected migration list/count in
  `tests/db.migrator.test.js`.
- Test a fresh database and a restart/upgrade path.

## Repair projects without an active owner

Before enabling the active-owner safeguard on an existing installation, take a
database backup and run `npm run remediate-project-owners -- --check` with the
production PostgreSQL `DATABASE_URL`. The check is read-only and exits with
status 1 while any project lacks an active owner. A database operator must
choose an active user and explicitly assign that user for each listed project:

```sh
npm run remediate-project-owners -- --assign <projectId> <userId> \
  --operator "operator name" --change-reference "release ticket"
```

The command takes the same user advisory lock used by account and membership
changes, locks the project, confirms there is still no active owner, assigns
the selected active user, and writes a `project.owner.remediation` audit entry
in one transaction. It requires `DATABASE_URL`; it cannot fall back to PGlite
or grant an application administrator new runtime data access. Run `--check`
again after the assignments and retain the audit entries with the deployment
record.

## Testing

```sh
./scripts/run-tests.sh fast       # no browser
./scripts/run-tests.sh unit       # store/auth unit tests
./scripts/run-tests.sh api        # API/integration/migration
./scripts/run-tests.sh static     # HTML/module/CSS contracts
./scripts/run-tests.sh e2e        # real Chrome
./scripts/run-tests.sh all        # everything
npm run test:coverage             # all suites + Node and browser coverage reports
```

Test types:

| Suite | Purpose |
|---|---|
| `unit` | pure helpers, auth primitives, store composition |
| `api` | HTTP contracts, tenant isolation, migrations, MCP |
| `static` | page structure, module imports, CSS wiring, API client contract |
| `e2e` | real browser user flows against a real server |
| desktop smoke | Electron starts, loads connect dialog, preload bridge exists |

The runner uses Electron as the Node runtime by default; CI overrides
`ELECTRON_BIN` to use Node 22. Run suites in separate processes; combined runs
can hang in some environments. Use `--verbose` for full TAP output.

`npm run test:coverage` runs the complete test runner and desktop smoke test,
then writes combined V8 coverage reports to `coverage/` (text summary, HTML,
and LCOV). CI uploads these reports as a seven-day artifact, with access
controlled by the repository's visibility and permissions. C8 collects
server, MCP, desktop, script, and frontend modules; desktop smoke runs inside
the same C8 process, and the shared Playwright helper adds Chromium coverage
for first-party `public/js/` modules. Playwright notes that coverage can still
reset during navigation even when reset is disabled, so browser figures may
undercount scripts across full page navigations. Vendor code and tests are
excluded, and `all` includes unvisited application modules in the report. The
coverage command requires Node.js 22 or newer on `PATH`; set `NODE_BIN` to an
explicit Node executable when it is installed elsewhere.
Open `coverage/index.html` for the whole-application report and
`coverage/authorization/index.html` for the focused report. The `files` list
in `scripts/authorization-coverage-manifest.json` is the strict metric scope:
each listed file must reach 100% statements, branches, functions, and lines.
This is full-file coverage of auth-relevant modules, so ordinary business
branches in a listed module count too. Mixed files stay outside that metric
list when non-authorization branches would make its scope misleading.
`semanticChecks` is a reviewed map from other auth-relevant source files to
test suites and rationale. Entries may also list named allow/deny cases; the
checker matches each case to a quoted `test(...)` declaration in the mapped
test files, but does not parse JavaScript to prove a declaration is active (a
declaration inside a block comment can match), inspect assertions, or prove
that every authorization decision has a case or 100% coverage. It verifies
the map against the reviewed source inventory, file existence, and suite
entries that the full runner actually executes. The test `semantic authorization
inventory includes every reviewed decision source and its suites` protects
the inventory from accidental removal.

Keep the C8 `include` list equal to the manifest `files` list. Exclusions are
forbidden in the focused config, and its extension and output paths are checked
explicitly. The checker rejects missing, duplicate, or unexecuted manifest
records and requires full line execution in LCOV before the native C8 threshold
check runs. The focused run reads the same `coverage/tmp` data as the full run
and writes HTML and LCOV into `coverage/authorization/`. Unit tests exercise
the real C8 report threshold with an unvisited file, an uncovered branch, and a
fully covered control case. The whole-application aggregate remains
informational and has no percentage threshold. A separate PostgreSQL 17 CI
service runs three authorization PostgreSQL suites, including first-admin setup
serialization against other user creation, task deletion and work-log writes,
project-member revocation including task creation, editor-role demotion, project-time association, and
project- and task-bound attachment uploads, opposing project moves, and last-owner
invariants under real lock contention.
Its coverage data is collected into the shared `coverage/tmp` directory used
by both reports; it adds no files to the twelve-file focused include list. The
operator-only owner remediation module is part of that strict metric list.
Local runs skip the PostgreSQL suite when `AUTHORIZATION_DATABASE_URL` is
unset; CI fails with a clear assertion if the variable is missing. Set it to a
PostgreSQL 17 database to run it locally.
The authorization matrix index records the exhaustive system/project/task
policy-action tests and route-level allow/deny evidence in
[Central Authorization Policy Matrix](authorization-policy-matrix.md). The
local full gate passed on 2026-12-28. PostgreSQL 17 contention execution and
the GitHub required-status-check setting remain external completion gates;
lifecycle persistence and compatibility work stays in the linked follow-up
ticket.

Remote MCP is covered by `tests/mcp.http.test.js` (Streamable HTTP handshake,
tools, per-user isolation, revoked tokens). Local stdio MCP is covered by
`tests/mcp.test.js` and `tests/mcp.projects.test.js` (per-user isolation).

### Regression coverage

`tests/regressions.e2e.test.js` keeps focused cases for bugs that were fixed in
the HEUTE cockpit and note-image editor:

| Regression | Test |
|---|---|
| HEUTE must be the default view | `regression: HEUTE is the default landing view` |
| Admin user creation and forced password change | `regression: admin UI creates users and forces the first password change` |
| Collapsible diary sidebar | `UI E2E: Diary sidebar section collapses and restores` |
| Week/month view groups, comments, collapsible days, month archive | `UI E2E: Week view shows tasks without hours, toggles comments, collapses days and hides empty days` |
| WAITING button active fill | `regression: WAITING button gets an active filled style` |
| WAITING lifecycle and clear action | `regression: waiting-for entry lifecycle is exact` |
| Due-date labels, row cues and overlay actions | `regression: due dates render overdue/today/later with accessible labels` |
| Global comments toggle | `regression: global HEUTE comments toggle shows and hides all panels` |
| Comment count must not shift the row | `regression: adding a comment does not shift the task row` |
| Comments editable inline/overlay | `regression: comments can be edited inline and in the task overlay` |
| Comments deletable inline | `regression: comments can be deleted inline` |
| Hours on planning rows | `regression: HEUTE hours update the total and persist` |
| Picker must not offer visible tasks | `regression: HEUTE picker excludes tasks already visible` |
| Notes overlay must fill the viewport | `regression: notes overlay fills the viewport` |
| Image width/frame after resize | `regression: image resize keeps pixel width and the frame stays in the editor` |
| Image move must not reset size | `regression: moving a framed image keeps width and disables native drag` |
| Ctrl+X / Ctrl+V on a framed image | `regression: Ctrl+X / Ctrl+V work with a framed image` |

Due-date classification is also unit-tested independently in
`tests/due-date.unit.test.js` (month/year/leap-day and DST boundaries).
The theme registry is unit-tested in `tests/themes.unit.test.js`; theme and
font-size selection/persistence plus calendar/icon color assertions are covered
by the browser E2E suite. Font-size levels are unit-tested in
`tests/font-size.unit.test.js`.
Admin roles, lifecycle, session/token revocation, forced password changes,
soft deletion and audit are covered by `tests/api.admin.test.js`.

Earlier refactor regressions are covered in the normal suites: overview
category sorting (`ui.e2e`), auth middleware (`auth.unit`), proxy trust and
error contracts (`api.auth` / `api.misc`), store facade collisions
(`store.unit`), UI module contracts (`ui.static`), and the Electron smoke test.

### Adding an E2E test

- Start a fresh test server with `startTestServer()`.
- Create a user with `setupAlice(srv)` or the cookie client helpers.
- Keep assertions independent of translated UI labels where possible; use
  `data-testid`.
- Assert both visible UI state and backend persistence.
- `withPage` fails on uncaught page errors, `console.error`, and unexpected
  404/5xx responses — fix those instead of ignoring them.

## i18n

- German UI strings are the source keys.
- `public/locales/de.js` maps source strings to German (mostly identity) and
  `en.js` to English.
- Use `tr('...')` and `trn('singular', 'plural', count)`.
- Error messages are localized from stable `err.code` values.
- Run `./scripts/run-tests.sh unit` for the translation-completeness test.

## API client

`public/js/core/api.js` is the only HTTP/SSE bridge. It sends
`X-Client-Id`, same-origin credentials, and forwards `err.code`. Import `api`
directly; do not add a global.

## Security-sensitive changes

- Read [security.md](security.md) before touching auth, cookies, proxy headers,
  rate limits, attachments, or tenant scoping.
- Never log raw passwords or API tokens.
- Keep SQL parameterized.
- Keep the static router traversal guard intact.

## CI

`.github/workflows/ci.yml` runs on Node 22:

1. `npm ci`
2. Chrome resolution
3. all test suites
4. Electron/Xvfb smoke test

Update docs in the same change as API/env/architecture changes.
