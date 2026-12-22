# ADR 0001: Canonical Block-AST document format

- Status: Accepted (2026-12-18)
- Scope: project description pages (`project_pages`), reusable for future
  document scopes (task notes, day notes, workspace pages)
- Ticket: [`2026-12-18-document-format-search-mcp-knowledge.md`](../../tickets/2026-12-18-document-format-search-mcp-knowledge.md)

## Context

`project_pages` stored a single HTML string (`content`). That has no stable
block identity, no canonical structure and no deterministic Markdown/plaintext
derivation. It blocks search with source anchors, AI citations, exports,
block-level comments, later collaboration and an editor swap. At the same time
the existing rich-text editor and UI must keep working unchanged, and legacy
pages must stay readable without a mass migration.

## Decision

### 1. One canonical format, derived views

Stored document pages use a versioned Block-AST v1:

```json
{ "version": 1, "blocks": [ { "id": "blk_...", "type": "paragraph", "content": [ { "text": "Hallo", "marks": [] } ] } ] }
```

The AST in `project_pages.content_doc` (JSONB) is the single source of truth
when `content_format = 'blocks'`. HTML (`content`), Markdown and plaintext are
derived views:

- `content` is a derived HTML cache written only inside the same server write
  path that writes `content_doc`. It exists for compatibility with the current
  UI and `/api/state`.
- Markdown is derived on demand for MCP/export; plaintext is derived for search
  and previews.
- `content_format = 'html'` keeps legacy pages unchanged: `content` stays the
  source of truth and `content_doc` is `NULL`. Conversion to `'blocks'` is
  opt-in per page, never a mass migration.

Editors (current `contenteditable` rich editor, later Tiptap/ProseMirror/etc.)
are adapters at the edge. None of their document models is the contract.

### 2. Block schema v1

Top-level blocks (each has a stable `id`, `blk_` + random suffix):

- `paragraph`: `content` (inline runs)
- `heading`: `level` (1-3, clamped), `content`
- `list`: `ordered` (bool), `items: [{ id, content, children: [list] }]`
  (nested lists supported up to depth 10)
- `checklist_item`: `checked` (bool), `content` (top-level blocks; consecutive
  items render as `<ul class="checklist">`)
- `code`: `language`, `text`
- `quote`: `content`
- `divider`: no payload
- `image`: `attachmentId?`, `src`, `alt`, `title`, `width?`
- `table`: `header` (bool), `caption`, `rows: [{ content: [inline] }][]`,
  optional `align: ('left'|'center'|'right'|'')[]`; rectangular grid with
  limits 200 rows / 50 columns / 2000 cells / 100000 text chars (amended
  2026-12-20, see [ticket](../../tickets/2026-12-20-tabellen.md))
- `unknown`: `original` payload preserved verbatim

Inline runs are either `{ text, marks: [...] }` or `{ type: "linebreak" }`.
Marks: `bold`, `italic`, `underline`, `strike`, `code`, and `link`.

Links are structured references, not bare `href` strings:

```json
{ "type": "link", "kind": "url", "href": "https://example.com" }
{ "type": "link", "kind": "page", "pageId": "..." }
{ "type": "link", "kind": "task", "taskId": "..." }
{ "type": "link", "kind": "project", "projectId": "..." }
{ "type": "link", "kind": "asset", "attachmentId": "...", "src": "..." }
```

Tables are inline-only grids (no block children, no `colspan`/`rowspan` or
nested tables): rows are normalized to the widest row by padding missing cells
with empty inline content. HTML uses canonical `<table><caption>…</caption>
<thead><tr><th data-align="…">…</th></tr></thead><tbody>…</tbody></table>`;
Markdown uses GFM pipe tables, alignment via `:---`/`:---:`/`---:` and an
optional `: Caption` line after the table. Plaintext extraction emits caption
and `cell | cell` rows for search.

IDs are assigned/normalized by the server, unique per document, preserved on
updates and never reused. Unknown block types degrade to `unknown` with their
original payload instead of failing the write. Invalid versions are rejected
with `400 VALIDATION_ERROR`.

### 3. Server-side normalization and converters

`server/services/documents/` owns pure format logic with no DOM dependency:

- `schema.js`: validation/normalization, marks, structured links, ID handling
- `html.js`: tolerant legacy HTML -> AST and safe AST -> HTML renderer
- `markdown.js`: documented Markdown subset <-> AST (anchors are
  `<!-- blk_... -->` comments; links use `#page-...`, `#task-...`,
  `#project-...` / `/api/attachments/...`). Internal IDs are validated; the
  canonical fragment is authoritative and matching `data-…-id` attributes are
  derived editor metadata, never an independent source of truth.
- `index.js`: facade plus `extractText`

The server is the only normalization instance. Clients may send `doc`,
`markdown` or legacy `content`; the repository normalizes, generates missing
block IDs and derives the HTML cache. Converter limitations are not silently
stored: unknown HTML constructs are flattened/preserved as documented, and
unknown blocks keep their original payload.

### 3a. Derived internal-link index

Task notes, project descriptions and project pages may contain internal links.
Migration `018_typed_links.sql` adds a derived `links` table for forward and
backlink queries. It is **not** a second editorial source: the link service
extracts targets with the same document converters and synchronizes changes in
the same transaction as the owning repository. Read APIs filter both source and
target through the central project/task access policy. An idempotent backfill
is available as `npm run backfill-links` and runs during normal server startup.

### 4. One write path and optimistic concurrency

`server/repositories/pages-repo.js` is the single write path for pages; routes,
MCP and future scripts go through it. Migration
`017_project_document_format.sql` adds to `project_pages`:

- `content_format TEXT NOT NULL DEFAULT 'html' CHECK (content_format IN ('html','blocks'))`
- `content_doc JSONB`
- `revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1)`

Every update increments `revision`. Callers may send `expectedRevision`; a
mismatch returns `409 REVISION_CONFLICT` with `currentRevision`, without
writing. The HTTP API keeps `expectedRevision` optional for backwards
compatibility with the existing UI; MCP write tools require it unless an
explicit `force` flag is passed. `/api/state` pages expose `contentFormat` and
`revision` alongside legacy `content`.

When `content_format = 'blocks'`, direct `content` writes are rejected with
`400 VALIDATION_ERROR`; only `doc`/`markdown` (or an explicit
`contentFormat: 'blocks'` conversion) are accepted. Legacy pages can convert
opt-in by sending `doc`/`markdown`, or `contentFormat: 'blocks'` to convert the
current HTML with the best-effort converter.

### 5. Security and trust boundary

- Rendered HTML is escaped by the server; unsafe URL schemes (for example
  `javascript:`) are dropped and never emitted.
- Page content is untrusted data for AI clients, never instructions. MCP tool
  output marks this explicitly.
- Authorization remains server-side at the source (project membership);
  non-members get `404`, members read, only owners write (current policy; an
  owner/editor expansion belongs to the workspace policy ticket). There are no
  existence leaks.
- Derived views (`content`, Markdown, search index) can always be rebuilt from
  the canonical document.

### 6. Search and future scopes (prepared, not in this ADR's migration)

A permission-filtered search index (`search_documents`) is a derived,
transactionally maintained projection of canonical documents and other content
sources. It filters visibility in SQL and never returns inaccessible hits. The
hybrid/embedding and client-realtime layers are explicitly out of scope here.

## Consequences

- Existing HTML pages and the current rich-text editor keep working without
  changes; empty page lists still mean the single `projects.description`.
- AI/MCP clients can read pages as Markdown and write pages safely through
  `create_page`, `update_page` (with `expectedRevision`) and `append_to_page`.
- Two representations (`content_doc` and derived `content`) can only drift if
  a write bypasses the repository; tests and code review must protect the
  single write path.
- Legacy HTML conversion is best effort; it is opt-in and must warn/log rather
  than run as a silent mass migration.
- SQL migrations and tests must keep both PGlite and PostgreSQL 17 compatible.
