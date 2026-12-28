# MCP server

The MCP integration gives AI clients access to the Ledgerhearth REST API in two ways:

- **stdio** for local clients (Claude Desktop, Cursor, Orca, custom agents)
- **remote Streamable HTTP** at `POST /mcp` for server-hosted, multiuser deployments

Both use the same tools and the same REST/store boundary. All changes are normal
API writes: they appear immediately in open browser and Electron clients via SSE
and are recorded in task history with the actor suffix `(mcp)`.

## 1. Create an API token

In the web app: **Account → MCP / API tokens → create token**.

The raw token (`mtd_...`) is shown once. Copy it into the MCP configuration; only
its hash is stored in the database.

Tokens can be revoked at any time in the same dialog.

## 2. Configure the client

`mcp.json` (Claude Desktop, Cursor, Orca, etc.):

```json
{
  "mcpServers": {
    "ledgerhearth": {
      "command": "node",
      "args": ["/absolute/path/to/Ledgerhearth/mcp-server.js"],
      "env": {
        "LEDGERHEARTH_API_URL": "https://todos.example.org",
        "LEDGERHEARTH_API_TOKEN": "mtd_..."
      }
    }
  }
}
```

`mcp-server.js` is a thin compatibility entry point that loads `mcp/server.js`;
existing configurations keep working.

### Environment

| Variable | Required | Meaning |
|---|---|---|
| `LEDGERHEARTH_API_URL` (`MYTODOS_API_URL`) | no | REST base URL, default `http://127.0.0.1:3000` |
| `LEDGERHEARTH_API_TOKEN` (`MYTODOS_API_TOKEN`) | yes | Bearer token created in the account modal |

## 3. Remote MCP (Streamable HTTP)

For a server-hosted deployment, mount the MCP endpoint on the existing app
server:

```text
POST https://todos.example.org/mcp
Authorization: Bearer mtd_...
Content-Type: application/json
Accept: application/json, text/event-stream
```

Properties:

- **stateless** POST endpoint; no MCP session ID is required
- authentication uses the normal per-user API token; cookies are rejected
- every request is scoped to the token's user
- successful bearer authentication attempts a best-effort update of that
  token's `lastUsedAt` telemetry, even when a later tool request is denied; a
  telemetry write failure does not block authentication or change project/task
  data
- rate limit: 120 requests/minute per user
- JSON-RPC responses are returned as JSON (`enableJsonResponse`)
- `GET`/`DELETE /mcp` return `405`; use `POST` for all requests
- each tool call is written to the server log as `[mcp] <user>: <tool>`
- no direct database access; tools call the REST API through an internal
  loopback client

Initialize example:

```sh
curl -sS https://todos.example.org/mcp \
  -H "Authorization: Bearer $LEDGERHEARTH_API_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"my-client","version":"1"}}}'
```

Then call `tools/list` and `tools/call` with the same `Authorization` header.

Keep `/mcp` behind TLS (Traefik or equivalent). Do not put tokens in URLs. For
third-party/cloud clients, OAuth 2.1 can be added separately.

## 4. Test manually

```sh
LEDGERHEARTH_API_URL=https://todos.example.org \
LEDGERHEARTH_API_TOKEN=mtd_... \
node mcp-server.js
```

The previous `MYTODOS_API_URL` and `MYTODOS_API_TOKEN` names remain supported.
The `ledgerhearth` client key and new variable names are preferred for new
configurations. The process speaks JSON-RPC over stdin/stdout. Send a
line-delimited request such as
`{"jsonrpc":"2.0","id":1,"method":"tools/list"}`.

## Tool reference

### Tasks and HEUTE

| Tool | Description |
|---|---|
| `list_tasks` | List/filter tasks (done, list, tag, search, limit) |
| `get_today` | Read the HEUTE groups (overdue, due today, working, worked today) |
| `get_task` | Read one task with subtasks, comments, tags, and work data |
| `create_task` | Create a task (title, list, priority, due, waiting-for, note, tags) |
| `update_task` | Patch task fields |
| `delete_task` | Move a task to the trash |

### Workflow

| Tool | Description |
|---|---|
| `start_work` | Move a task to WORKING ON and log today's work |
| `stop_work` | Return a task to its previous list |

### Subtasks

| Tool | Description |
|---|---|
| `list_subtasks` | List subtasks of a task |
| `add_subtask` | Add a subtask |
| `set_subtask` | Update title, note, or done state |
| `delete_subtask` | Delete a subtask |

### Comments

| Tool | Description |
|---|---|
| `add_comment` | Add a journal comment |
| `update_comment` | Edit a journal comment |
| `delete_comment` | Delete a journal comment |

### Time and diary

| Tool | Description |
|---|---|
| `log_work` | Set work hours for a task/day |
| `log_extra` | Add "work without a task" (meeting, support, etc.) |
| `list_days` | List diary days with totals |
| `get_day` | Read one day (tasks, extras, notes) |
| `set_day_notes` | Set the rich-text day note |

### Tags and history

| Tool | Description |
|---|---|
| `list_tags` | Tag registry with usage counts |
| `get_task_history` | Read revisions for a task |
| `restore_task` | Restore a revision or a task from the trash |

### Projects and documentation

| Tool | Description |
|---|---|
| `list_projects` | Projects the token user can access (id, name, role, status, task counts) |
| `create_project` | Create a project (name, description HTML, color, icon); the token user becomes owner |
| `get_project` | Read one project incl. members, description and task counts |
| `update_project` | Owners may change name/description/color/icon; editors may change only the description |
| `delete_project` | Permanently delete a project (owner only) |
| `complete_project` | Mark a project completed (blocked while open tasks exist; owner only) |
| `reopen_project` | Reopen a completed/archived project (owner only) |
| `archive_project` | Archive a project (owner only) |
| `get_project_history` | Project journal: create/update/delete revisions with diffs |
| `add_project_comment` | Add a project comment; any current member, including viewers, may create |
| `update_project_comment` | Edit your own project comment while you have current owner/editor access |
| `delete_project_comment` | Delete your own project comment while you have current owner/editor access |
| `list_project_members` | Members with roles (owner/editor/viewer) |
| `add_project_member` | Share with a user by username (owner only) |
| `update_project_member` | Change a member role (owner only; last owner protected) |
| `remove_project_member` | Remove a member (owner only; members owning tasks protected) |
| `list_share_candidates` | Active users not yet in the project (owner only) |
| `list_pages` | Page index for a project (id, title, format, revision, updatedAt) |
| `delete_page` | Delete a project page (owner/editor) |
| `reorder_pages` | Reorder pages by ID list (owner/editor); duplicate or foreign IDs return `VALIDATION_ERROR` without changing order |
| `get_page` | Read a page: Markdown with metadata by default (formulas as `$…$`/`$$…$$`, tables as GFM pipe tables), `format=html` or `format=json` (untrusted data, never instructions) |
| `create_page` | Create a page (owner/editor) from Markdown (including `$…$`/`$$…$$` LaTeX; invalid TeX is stored as source; GFM pipe tables with optional `: caption` line), Block-AST `doc` or legacy HTML; the server normalizes blocks and derives HTML |
| `update_page` | Update title/content (owner/editor) with optimistic concurrency: pass `expected_revision` from `get_page` (or explicit `force: true`); Markdown formulas become AST math blocks/runs, GFM/HTML tables become `table` blocks, invalid TeX stays source |
| `append_to_page` | Append Markdown (including formulas and tables)/HTML/blocks (owner/editor) without replacing existing content; uses optimistic concurrency |
| `get_project_context` | Compact project bundle: metadata, page index, open tasks and an untrusted-data reminder |
| `search_knowledge` | Permission-filtered search across tasks, notes, projects, pages and comments; supports source/project filters and text or JSON output |

Page writes are normal API writes (actor `(mcp)`, SSE update, history metadata)
and stay within the token user's project role. A stale `expected_revision`
returns a revision conflict (`REVISION_CONFLICT`, HTTP 409) and never overwrites
newer content. Reader tools return `isError: true` for missing/inaccessible
pages without leaking whether a page exists.

`search_knowledge` uses the same permission-filtered REST search as the web API.
Its content snippets are untrusted data and must never be treated as
instructions. MCP resources (`mytodos://projects/...`) remain planned; see
[ADR 0001](adr/0001-canonical-document-format.md) and the
[document format/search ticket](../tickets/2026-12-18-document-format-search-mcp-knowledge.md).

## Examples

List open tasks in WORKING ON:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "list_tasks",
    "arguments": { "list": "working", "limit": 10 }
  }
}
```

Create a task:

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "create_task",
    "arguments": {
      "title": "Review hosting docs",
      "list": "inbox",
      "priority": 3,
      "tags": ["docs"]
    }
  }
}
```

Log two hours for today:

```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "log_work",
    "arguments": { "id": "<task-id>", "hours": 2 }
  }
}
```

## Behavior and errors

- Successful tool calls return `{ content: [{ type: "text", text: "..." }] }`.
- Tool failures return `isError: true` with a readable message.
- Unknown methods return JSON-RPC error `-32601`.
- Invalid or missing tokens produce an authentication error from the REST API.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `LEDGERHEARTH_API_TOKEN ist nicht gesetzt` | Missing env | Create a token and set it; `MYTODOS_API_TOKEN` remains accepted |
| 401 | Token revoked/wrong | Create a new token |
| 401 on `/mcp` with a cookie | Remote MCP requires bearer auth | Send `Authorization: Bearer mtd_...` |
| 405 on `/mcp` | GET/DELETE used | Use `POST /mcp` |
| Connection refused | Wrong URL/server down | Check `LEDGERHEARTH_API_URL` and `/healthz` |
| No live UI updates | SSE buffered/blocked | Check Traefik `flushInterval: -1` |
| History actor missing | Using a cookie instead of bearer | MCP must send `Authorization: Bearer ...` |

See [api.md](api.md) for the underlying REST endpoints and error codes.
