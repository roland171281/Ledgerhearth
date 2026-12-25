-- Give history rows a monotonic insertion order independent of wall-clock ties.
ALTER TABLE task_history ADD COLUMN IF NOT EXISTS history_seq BIGINT;
ALTER TABLE task_history ADD COLUMN IF NOT EXISTS trash_restore_eligible BOOLEAN NOT NULL DEFAULT FALSE;
CREATE SEQUENCE IF NOT EXISTS task_history_history_seq_seq;

WITH ranked_history AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY changed_at ASC, user_id ASC, rev ASC) AS sequence_value
  FROM task_history
)
UPDATE task_history h
SET history_seq = ranked_history.sequence_value
FROM ranked_history
WHERE h.id = ranked_history.id AND h.history_seq IS NULL;

SELECT setval(
  'task_history_history_seq_seq',
  COALESCE((SELECT MAX(history_seq) + 1 FROM task_history), 1),
  FALSE
);
ALTER TABLE task_history ALTER COLUMN history_seq
  SET DEFAULT nextval('task_history_history_seq_seq');
ALTER TABLE task_history ALTER COLUMN history_seq SET NOT NULL;
ALTER SEQUENCE task_history_history_seq_seq OWNED BY task_history.history_seq;
CREATE UNIQUE INDEX IF NOT EXISTS task_history_history_seq_uidx ON task_history (history_seq);
CREATE INDEX IF NOT EXISTS task_history_lifecycle_order_idx ON task_history (task_id, history_seq DESC);

-- Work logs outlive a deleted task and remain actor-owned diary records until purge.
ALTER TABLE work_logs DROP CONSTRAINT IF EXISTS work_logs_task_id_fkey;

-- Serialize task recreation and trash restore even while the task row is absent.
CREATE TABLE IF NOT EXISTS task_lifecycle_locks (
  task_id TEXT PRIMARY KEY
);
