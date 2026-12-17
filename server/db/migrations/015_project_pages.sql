-- Optional multi-page project descriptions.
--
-- Opt-in only: an empty page list means the project keeps using the single
-- projects.description rich-text field exactly as before. Nothing is copied or
-- migrated here. Deleting the last page returns to the single description.
CREATE TABLE IF NOT EXISTS project_pages (
  id         TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT '',
  content    TEXT NOT NULL DEFAULT '',
  position   INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS project_pages_project_idx ON project_pages (project_id, position, id);
