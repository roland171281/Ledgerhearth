-- Canonical document format on project pages.
--
-- `content_format = 'html'` keeps legacy pages exactly as before: `content` is
-- the source of truth and `content_doc` stays NULL. `content_format = 'blocks'`
-- makes `content_doc` (Block-AST v1) canonical and `content` a derived HTML
-- cache rendered by the same server write path. `revision` drives optimistic
-- concurrency (expectedRevision -> 409 REVISION_CONFLICT).
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS content_format TEXT NOT NULL DEFAULT 'html'
  CHECK (content_format IN ('html', 'blocks'));
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS content_doc JSONB;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1
  CHECK (revision >= 1);
