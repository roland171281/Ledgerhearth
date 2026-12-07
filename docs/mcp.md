# MCP server

The MCP server gives AI clients (Claude Desktop, Cursor, Orca, custom agents)
access to the myTODOs REST API over stdio JSON-RPC. It has no npm dependencies
and requires Node.js 18+.

All changes are normal API writes: they appear immediately in open browser and
Electron clients via SSE and are recorded in task history with the actor suffix
`(mcp)`.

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
    "mytodos": {
      "command": "node",
      "args": ["/absolute/path/to/myTODOs/mcp-server.js"],
      "env": {
        "MYTODOS_API_URL": "https://todos.example.org",
        "MYTODOS_API_TOKEN": "mtd_..."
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
| `MYTODOS_API_URL` | no | REST base URL, default `http://127.0.0.1:3000` |
| `MYTODOS_API_TOKEN` | yes | Bearer token created in the account modal |

## 3. Test manually

```sh
MYTODOS_API_URL=https://todos.example.org \
MYTODOS_API_TOKEN=mtd_... \
node mcp-server.js
```

The process speaks JSON-RPC over stdin/stdout. Send a line-delimited request such
as `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`.

## Tool reference

### Tasks

| Tool | Description |
|---|---|
| `list_tasks` | List/filter tasks (done, list, tag, search, limit) |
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
| `MYTODOS_API_TOKEN ist nicht gesetzt` | Missing env | Create a token and set it |
| 401 | Token revoked/wrong | Create a new token |
| Connection refused | Wrong URL/server down | Check `MYTODOS_API_URL` and `/healthz` |
| No live UI updates | SSE buffered/blocked | Check Traefik `flushInterval: -1` |
| History actor missing | Using a cookie instead of bearer | MCP must send `Authorization: Bearer ...` |

See [api.md](api.md) for the underlying REST endpoints and error codes.
