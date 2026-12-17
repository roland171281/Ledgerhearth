-- Repair installations where 012_project_sharing was already recorded as applied
-- before the attachments.project_id column existed. Idempotent on healthy DBs.
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS project_id TEXT REFERENCES projects(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS attachments_project_idx ON attachments (project_id) WHERE project_id IS NOT NULL;
