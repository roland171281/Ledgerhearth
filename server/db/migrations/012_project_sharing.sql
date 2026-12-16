-- Shared projects: multiple owners/editors/viewers per project.
-- `projects.user_id` stays the creator for compatibility; authorization uses
-- `project_members` (existing projects get an owner membership backfilled).
CREATE TABLE IF NOT EXISTS project_members (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')),
  added_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX IF NOT EXISTS project_members_user_idx ON project_members (user_id);

INSERT INTO project_members (project_id, user_id, role, added_by, created_at)
SELECT p.id, p.user_id, 'owner', p.user_id, p.created_at
FROM projects p
ON CONFLICT (project_id, user_id) DO NOTHING;

-- Task owner can differ from the creator (`user_id`); reassignment moves only
-- ownership, while creator/author/history remain attributed.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS owner_id TEXT REFERENCES users(id) ON DELETE SET NULL;
UPDATE tasks SET owner_id = user_id WHERE owner_id IS NULL;
CREATE INDEX IF NOT EXISTS tasks_owner_idx ON tasks (owner_id);

ALTER TABLE attachments ADD COLUMN IF NOT EXISTS project_id TEXT REFERENCES projects(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS attachments_project_idx ON attachments (project_id) WHERE project_id IS NOT NULL;
