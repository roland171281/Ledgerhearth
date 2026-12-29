-- Shared task labels are independent from each user's personal tag registry.
CREATE TABLE IF NOT EXISTS task_labels (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  PRIMARY KEY (task_id, name)
);

CREATE UNIQUE INDEX IF NOT EXISTS task_labels_task_name_lower_uidx
  ON task_labels (task_id, LOWER(name));

INSERT INTO task_labels (task_id, name)
SELECT task_id, MIN(tag_name)
FROM task_tags
WHERE BTRIM(tag_name) <> ''
GROUP BY task_id, LOWER(BTRIM(tag_name))
ON CONFLICT DO NOTHING;

DROP TABLE task_tags;
