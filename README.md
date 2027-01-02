# Ledgerhearth

Ledgerhearth is licensed under the [MIT License](LICENSE). Third-party
components are subject to their own licenses; see [third-party notices](THIRD_PARTY_NOTICES.md).

**A multi-user GTD app for web and desktop that helps you capture, plan, and finish your work — and then gets out of your way.**

[![CI](https://github.com/roland171281/Ledgerhearth/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/roland171281/Ledgerhearth/actions/workflows/ci.yml)

A multi-user **Getting Things Done** app for the web and desktop, with a diary,
time tracking, subtasks, tags, Trac-style task history (including trash),
a central PostgreSQL database, and an MCP server for AI assistants.

> 🐘 PostgreSQL in a Podman container · 🌐 Browser UI behind Traefik ·
> 🖥️ Electron thin client · 👥 Multi-user login and API tokens ·
> 🔄 Live sync via SSE

![Ledgerhearth inbox with sidebar](docs/screenshots/inbox-sidebar.png)

| Overview | Task overlay |
|---|---|
| ![Kanban overview](docs/screenshots/overview.png) | ![Task overlay with subtasks](docs/screenshots/overlay-subtasks.png) |

| Day view | Tags |
|---|---|
| ![Day view](docs/screenshots/tagesansicht.png) | ![Tag management](docs/screenshots/tags.png) |

| Project pages and outline | Project-scoped search |
|---|---|
| ![Project page with the page rail, heading outline and task section](docs/screenshots/project-pages.png) | ![Project-scoped search with a result in the project description](docs/screenshots/project-description-search.png) |

![Project sharing dialog with owner, editor and viewer roles](docs/screenshots/project-sharing.png)

*Project sharing with owner, editor and viewer roles.*

## Why Ledgerhearth?

- **Capture first, decide later.** Everything starts in the INBOX and moves
  through WORKING ON, BACKLOG, WAITING, and DONE.
- **Today at a glance.** HEUTE is the default landing view and combines
  deadlines, WORKING ON, and work already logged into one day cockpit.
  Completed tasks stay collapsed at the bottom; one checkbox expands all
  comments.
- **One task, one place.** The task overlay keeps the current view behind it:
  edit, add subtasks, write comments, inspect history, close with `Esc`.
- **A real audit trail.** Field, tag, subtask, and work-log changes become
  revisions. Old revisions can be previewed and restored.
- **Time is part of the task.** Track hours per task/day, add "extras" for work
  without a task, and keep day notes in the diary.
- **Works where you work.** Browser, Electron thin client, or MCP client — local
  stdio or remote Streamable HTTP with per-user tokens — all against the same
  server and the same live state.
- **No frontend build step.** Native ES modules, plain CSS with cascade layers,
  and SQL migrations shipped with the app.

## Quick start (local, no Podman)

Requirements: **Node.js 22+** and npm. No external PostgreSQL is required for
local development; without `DATABASE_URL`, the server uses embedded PGlite in
`data/pg-dev`.

```sh
npm ci
./start-server.sh
```

Open <http://127.0.0.1:3000>. On first start, the app shows the setup screen for
the first account.

Run the test suites:

```sh
npm test
```

More options:

```sh
./scripts/run-tests.sh fast       # no browser E2E
./scripts/run-tests.sh unit       # unit tests only
./scripts/run-tests.sh e2e        # Playwright E2E only
npm run test:desktop              # Electron smoke test (Linux/Xvfb)
```

## Documentation

| Document | Audience | Contents |
|---|---|---|
| [docs/getting-started.md](docs/getting-started.md) | Developers | Local setup, test runner, CI |
| [docs/architecture.md](docs/architecture.md) | Developers | Layers, data flow, modules |
| [docs/development.md](docs/development.md) | Developers | Conventions, adding routes/views/migrations |
| [docs/operations.md](docs/operations.md) | Operators | Podman, Traefik, env vars, deploy, backup |
| [docs/security.md](docs/security.md) | Operators/Developers | Auth, tokens, rate limits, proxy trust |
| [docs/mcp.md](docs/mcp.md) | AI/MCP users | Tokens, config, tool reference |
| [docs/desktop.md](docs/desktop.md) | Desktop users | Electron client and Windows build |
| [docs/api.md](docs/api.md) | Integrators | REST endpoints, errors, SSE |
| [docs/keyboard.md](docs/keyboard.md) | Everyone | Keyboard shortcuts and command palette |
| [docs/migration-json.md](docs/migration-json.md) | Operators | Import legacy `data.json` |
| [docs/troubleshooting.md](docs/troubleshooting.md) | Everyone | Common failures and fixes |

Start here: [docs/README.md](docs/README.md).

## Feature highlights

### Tasks and subtasks

- Quick add directly in a list; new tasks land in the current context.
- Due dates are deadlines, not reminders: relative labels (overdue, today,
  tomorrow, next seven days) in lists, OVERVIEW cards and HEUTE rows,
  accessible full dates, and quick actions in the overlay (`Today`, `Tomorrow`,
  `Next week`, `Clear`).
- Floating task overlay with `Esc` to close.
- Mouse wheel on list, priority, and due date in the overlay.
- Rich-text notes: formatting, checklists, internal and external links,
  formulas, tables, Mermaid diagrams, images (paste, drag & drop, or upload),
  and resizable images stored centrally in PostgreSQL. See the
  [user guide](docs/using-ledgerhearth.md) for editor and search workflows.
- Subtasks with their own notes and drag-and-drop ordering.
- Global content search across tasks, projects, project pages, comments, and
  diary notes, with type filters and project scope. `/` still focuses the
  current view's local filter, which also matches task tags and waiting-for.
- Tag filter popover with usage counts and removable active-filter chips.
- Sort pills per list (priority, due, created, title; more under "More"),
  persisted locally. OVERVIEW uses one sort order for all columns.

### Keyboard

- `Ctrl/Cmd+K` opens separate **Commands** and **Search** modes; the magnifier
  in the sidebar logo row opens Search directly. `?` or the sidebar **?**
  button shows all shortcuts.
- `N` creates a task, `/` focuses the current search.
- `Ctrl/Cmd+Shift+S` adds a subtask in the task dialog.
- `G` sequences navigate to Inbox, Today, Overview, and Diary.
- Single-key shortcuts are disabled inside inputs, the editor, and IME composition.

### Projects

- A single **PROJEKTE** category in the sidebar opens the project list.
- Projects open in a window like tasks; the collapsible, maximizable rich-text
  description sits above the project's tasks.
- Headings in the description or active page create a clickable outline. The
  editor toolbar's search stays scoped to the open project name, description
  and pages.
- Project descriptions and pages open locked for owners and editors. Choose
  **Bearbeiten** to change text or page structure; choose **Sperren** to leave
  edit mode. Viewers remain read-only.
- Projects can also contain a navigable set of rich-text pages. Owners and
  editors create, edit and delete pages; viewers can read them. On desktop,
  pages can be reordered by dragging a page row or with the keyboard.
- The task area mirrors the HEUTE cockpit: one blue Aufgaben box, colored dot headings, compact rows, checkbox, priority and task comments.
- Tasks opened from a project stay in an inset overlay and return to the project when closed.
- Projects have active/completed/archived states; completion is blocked while open tasks remain.
- Project comments and a read-only project change history live in the project
  window.
- Projects can be shared with owners, editors and viewers; tasks stay owned by their creator and can be transferred explicitly.

### Comments and history

- Per-task journal comments, separate from the description.
- Every change to fields, tags, subtasks, or work logs is recorded as a
  revision with timestamp and actor (`web` or `mcp`).
- Debounced text edits are coalesced into one revision instead of one per
  keystroke.
- Word diff for note changes, read-only revision preview, and restore.
- Deleted tasks stay in the trash and can be restored from DONE.

### Diary and time tracking

- Collapsible diary section in the sidebar; the state is remembered locally.
- Week/month view: detailed collapsible week days, plus a compact five-column
  month archive with dynamic “+N more” task lines.
- Per day: tasks with hours (`±0.5 h` with the mouse wheel) and extras without a
  task (meetings, support, etc.).
- Rich-text day notes and a "done that day" section.
- Sidebar day list with quick totals, including the next day for planning.

### Multi-user and security

- Personal tasks, diary entries, tags, and time logs are user-scoped. Shared
  project data is available to project members according to their role; see
  the [security guide](docs/security.md).
- Passwords hashed with `crypto.scrypt` (`timingSafeEqual`), signed `HttpOnly`
  session cookies (`COOKIE_SECURE=auto`).
- `TRUST_PROXY` is **off by default**; proxy headers are honored only when
  explicitly enabled behind a trusted reverse proxy.
- Account modal: password change, API tokens (`mtd_...`), server URL, logout,
  sign out all sessions.
- Local user administration: admin/member roles, create/deactivate users,
  password resets, forced first password change, session/token revocation,
  audit log, and CLI break-glass.
- Per-user language (German/English), color theme, and accent color.
- Curated themes: **Hell**, **Dunkel**, **Warm**, **Nord**, **Ozean**, **Wald**,
  **Mitternacht**, **Rosé** and **Hoher Kontrast**.
- Per-user text size: **Klein**, **Normal**, **Groß**, **Sehr groß**.

## Production

The documented production setup is Podman + PostgreSQL + Traefik. The Compose setup
publishes the app on `127.0.0.1`; Traefik terminates TLS and forwards requests.

See [docs/operations.md](docs/operations.md) for the complete guide, including
the `TRUST_PROXY`/`COOKIE_SECURE` matrix, updates, backups, and restores.

```sh
cp .env.example .env
# set POSTGRES_PASSWORD and SESSION_SECRET (openssl rand -hex 32)
podman compose up -d --build
curl -s http://127.0.0.1:3000/healthz
```

## Stack

- **Backend:** Node.js 22, plain `http`, PostgreSQL via `pg` or embedded PGlite.
- **Frontend:** native ES modules, no bundler, CSS cascade layers, gettext-style
  i18n with German source strings.
- **Desktop:** Electron thin client; no local data store.
- **MCP:** dependency-free stdio server speaking to the REST API with a bearer
  token.
- **Tests:** Node test runner via Electron-as-Node, Playwright E2E against real
  Chrome, plus an Electron/Xvfb smoke test.
- **CI:** GitHub Actions on Node 22.
