-- Project description: rich-text working basis of a project (like a task note,
-- may contain images referencing /api/attachments). Additive and backward
-- compatible: existing projects get an empty description; older app versions
-- simply ignore the new column.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
