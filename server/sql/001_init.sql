-- myTODOs PostgreSQL Schema (Multi-User)
-- Kompatibel mit PostgreSQL 16/17 und @electric-sql/pglite

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT,
  auth_source TEXT NOT NULL DEFAULT 'local',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_uidx ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS api_tokens_user_idx ON api_tokens (user_id);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  list TEXT NOT NULL DEFAULT 'inbox',
  done BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  waiting_for TEXT NOT NULL DEFAULT '',
  due TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  priority SMALLINT NOT NULL DEFAULT 5,
  prev_list TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS tasks_user_idx ON tasks (user_id, list, done);

-- Prioritätsskala: P1 = kritisch ... P5 = niedrig (Default P5). Die einmalige
-- Migration bestehender Daten (Legacy 0–10 + Spiegelung) läuft in server/db.js.

CREATE TABLE IF NOT EXISTS subtasks (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  done BOOLEAN NOT NULL DEFAULT FALSE,
  note TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS subtasks_task_idx ON subtasks (task_id, position);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS comments_task_idx ON comments (task_id, created_at);

CREATE TABLE IF NOT EXISTS work_logs (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  hours NUMERIC(4,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, task_id, work_date)
);
CREATE INDEX IF NOT EXISTS work_logs_date_idx ON work_logs (user_id, work_date);

CREATE TABLE IF NOT EXISTS days (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, work_date)
);

CREATE TABLE IF NOT EXISTS day_extras (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  hours NUMERIC(4,2) NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS day_extras_date_idx ON day_extras (user_id, work_date);

CREATE TABLE IF NOT EXISTS tags (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  PRIMARY KEY (user_id, name)
);
CREATE UNIQUE INDEX IF NOT EXISTS tags_user_lower_uidx ON tags (user_id, LOWER(name));

CREATE TABLE IF NOT EXISTS task_tags (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tag_name TEXT NOT NULL,
  PRIMARY KEY (user_id, task_id, tag_name),
  FOREIGN KEY (user_id, tag_name) REFERENCES tags(user_id, name) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS task_tags_tag_idx ON task_tags (user_id, tag_name);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS attachments_user_idx ON attachments (user_id);

CREATE TABLE IF NOT EXISTS task_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  changed_at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  changes JSONB NOT NULL,
  snapshot JSONB NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS task_history_rev_uidx ON task_history (user_id, task_id, rev);
CREATE INDEX IF NOT EXISTS task_history_user_action_idx ON task_history (user_id, action, changed_at);
