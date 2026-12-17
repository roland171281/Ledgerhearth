-- Work logs stay with the person who worked. A title snapshot keeps the
-- historical diary entry readable after a task changes owner or disappears.
ALTER TABLE work_logs ADD COLUMN IF NOT EXISTS task_title TEXT NOT NULL DEFAULT '';
UPDATE work_logs w
SET task_title = t.title
FROM tasks t
WHERE w.task_id = t.id AND w.task_title = '';
