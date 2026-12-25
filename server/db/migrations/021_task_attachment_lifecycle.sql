-- Keep task-bound images through Trash and remove them only on permanent purge.
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS task_id TEXT;
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS url_rotated_at TIMESTAMPTZ;
-- Preserve the project scope already recorded by legacy project uploads.
-- Rows without a project binding remain unavailable until safely classified.
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS scope_type TEXT NOT NULL DEFAULT 'legacy'
  CHECK (
    (scope_type = 'legacy' AND task_id IS NULL)
    OR (scope_type = 'personal' AND task_id IS NULL AND project_id IS NULL)
    OR (scope_type = 'project' AND task_id IS NULL AND project_id IS NOT NULL)
    OR (scope_type = 'task' AND task_id IS NOT NULL AND project_id IS NULL)
  );
UPDATE attachments SET scope_type = 'project'
WHERE scope_type = 'legacy' AND project_id IS NOT NULL AND task_id IS NULL;
CREATE INDEX IF NOT EXISTS attachments_task_idx ON attachments (task_id) WHERE task_id IS NOT NULL;
