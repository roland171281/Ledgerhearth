-- Derived index for structured internal rich-text links.
-- The document/task/project content remains authoritative; this table only
-- accelerates forward/backlink queries and is synchronized by the link service.
CREATE TABLE IF NOT EXISTS links (
  id         TEXT PRIMARY KEY,
  from_type  TEXT NOT NULL CHECK (from_type IN ('task', 'project', 'project_page')),
  from_id    TEXT NOT NULL,
  to_type    TEXT NOT NULL CHECK (to_type IN ('task', 'project', 'project_page')),
  to_id      TEXT NOT NULL,
  relation   TEXT NOT NULL DEFAULT 'references' CHECK (relation = 'references'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (from_type, from_id, to_type, to_id, relation)
);
CREATE INDEX IF NOT EXISTS links_from_idx ON links (from_type, from_id, relation);
CREATE INDEX IF NOT EXISTS links_to_idx ON links (to_type, to_id, relation);
