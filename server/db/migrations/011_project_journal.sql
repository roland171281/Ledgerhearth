-- Project journal: flat comments and a lightweight change history per project.
-- Comments belong to the project and disappear with it; history is an audit log
-- (project_id is intentionally not a foreign key, like task_history.task_id).
CREATE TABLE IF NOT EXISTS project_comments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS project_comments_project_idx ON project_comments (project_id, created_at);

CREATE TABLE IF NOT EXISTS project_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  changed_at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  changes JSONB NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS project_history_rev_uidx ON project_history (user_id, project_id, rev);
CREATE INDEX IF NOT EXISTS project_history_user_idx ON project_history (user_id, changed_at);
