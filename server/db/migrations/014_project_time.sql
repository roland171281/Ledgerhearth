-- Project-linked time without a task (meetings, pair programming without a
-- specific task). Entries remain personal diary extras; project_id is context.
ALTER TABLE day_extras ADD COLUMN IF NOT EXISTS project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS day_extras_project_idx ON day_extras (project_id) WHERE project_id IS NOT NULL;
