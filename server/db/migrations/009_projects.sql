-- Projects: flat parent grouping above tasks (exactly one nullable project per task).
-- Backward compatible: column is nullable, old app versions ignore the new
-- table/column; existing rows get project_id = NULL.
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS projects_user_status_idx ON projects (user_id, status, sort_order);
-- One active project per name per user (case-insensitive) keeps pickers unambiguous.
CREATE UNIQUE INDEX IF NOT EXISTS projects_user_name_idx ON projects (user_id, lower(name)) WHERE status = 'active';

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS tasks_project_idx ON tasks (project_id) WHERE project_id IS NOT NULL;
