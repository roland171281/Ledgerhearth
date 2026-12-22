CREATE TABLE IF NOT EXISTS search_documents (
  source_type TEXT NOT NULL CHECK (source_type IN (
    'task', 'comment', 'day_note', 'project', 'project_page', 'project_comment'
  )),
  source_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  project_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  search_vector TSVECTOR NOT NULL,
  PRIMARY KEY (source_type, source_id)
);
CREATE INDEX IF NOT EXISTS search_documents_vector_idx ON search_documents USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS search_documents_project_idx ON search_documents (project_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS search_documents_user_idx ON search_documents (user_id, changed_at DESC);

CREATE OR REPLACE FUNCTION mytodos_search_plain_text(value TEXT) RETURNS TEXT
LANGUAGE SQL IMMUTABLE AS $$
  SELECT btrim(regexp_replace(
    regexp_replace(COALESCE(value, ''), '<(script|style)[^>]*>.*?</(script|style)>', ' ', 'gis'),
    '<[^>]*>', ' ', 'g'
  ))
$$;

CREATE OR REPLACE FUNCTION mytodos_sync_search_document() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  source_kind TEXT;
  source_key TEXT;
  owner_key TEXT;
  project_key TEXT;
  heading TEXT;
  content_text TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_TABLE_NAME = 'days' THEN
      source_kind := 'day_note';
      source_key := OLD.user_id || ':' || OLD.work_date;
    ELSE
      CASE TG_TABLE_NAME
        WHEN 'tasks' THEN source_kind := 'task';
        WHEN 'comments' THEN source_kind := 'comment';
        WHEN 'projects' THEN source_kind := 'project';
        WHEN 'project_pages' THEN source_kind := 'project_page';
        WHEN 'project_comments' THEN source_kind := 'project_comment';
      END CASE;
      source_key := OLD.id;
    END IF;
    DELETE FROM search_documents WHERE source_type = source_kind AND source_id = source_key;
    RETURN OLD;
  END IF;

  CASE TG_TABLE_NAME
    WHEN 'tasks' THEN
      source_kind := 'task'; source_key := NEW.id;
      owner_key := COALESCE(NEW.owner_id, NEW.user_id); project_key := NEW.project_id;
      heading := NEW.title; content_text := mytodos_search_plain_text(NEW.note);
    WHEN 'comments' THEN
      source_kind := 'comment'; source_key := NEW.id; owner_key := NEW.user_id;
      SELECT COALESCE(t.owner_id, t.user_id), t.project_id, t.title
        INTO owner_key, project_key, heading FROM tasks t WHERE t.id = NEW.task_id;
      content_text := mytodos_search_plain_text(NEW.text);
    WHEN 'days' THEN
      source_kind := 'day_note'; source_key := NEW.user_id || ':' || NEW.work_date;
      owner_key := NEW.user_id; project_key := NULL; heading := NEW.work_date;
      content_text := mytodos_search_plain_text(NEW.notes);
    WHEN 'projects' THEN
      source_kind := 'project'; source_key := NEW.id; owner_key := NEW.user_id;
      project_key := NEW.id; heading := NEW.name; content_text := mytodos_search_plain_text(NEW.description);
    WHEN 'project_pages' THEN
      source_kind := 'project_page'; source_key := NEW.id; project_key := NEW.project_id;
      SELECT p.user_id INTO owner_key FROM projects p WHERE p.id = NEW.project_id;
      heading := NEW.title; content_text := mytodos_search_plain_text(NEW.content);
    WHEN 'project_comments' THEN
      source_kind := 'project_comment'; source_key := NEW.id;
      owner_key := NEW.user_id; project_key := NEW.project_id;
      SELECT p.name INTO heading FROM projects p WHERE p.id = NEW.project_id;
      content_text := mytodos_search_plain_text(NEW.text);
  END CASE;

  IF owner_key IS NULL THEN
    DELETE FROM search_documents WHERE source_type = source_kind AND source_id = source_key;
    RETURN NEW;
  END IF;
  INSERT INTO search_documents (
    source_type, source_id, user_id, project_id, title, body, changed_at, search_vector
  ) VALUES (
    source_kind, source_key, owner_key, project_key, COALESCE(heading, ''),
    COALESCE(content_text, ''), NOW(),
    to_tsvector('simple', COALESCE(heading, '') || ' ' || COALESCE(content_text, ''))
  )
  ON CONFLICT (source_type, source_id) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    project_id = EXCLUDED.project_id,
    title = EXCLUDED.title,
    body = EXCLUDED.body,
    changed_at = EXCLUDED.changed_at,
    search_vector = EXCLUDED.search_vector;

  IF source_kind = 'task' THEN
    UPDATE search_documents d SET
      user_id = owner_key,
      project_id = project_key,
      title = COALESCE(heading, ''),
      search_vector = to_tsvector('simple', COALESCE(heading, '') || ' ' || d.body)
    FROM comments c
    WHERE d.source_type = 'comment' AND d.source_id = c.id AND c.task_id = source_key;
  ELSIF source_kind = 'project' THEN
    UPDATE search_documents d SET
      title = COALESCE(heading, ''),
      search_vector = to_tsvector('simple', COALESCE(heading, '') || ' ' || d.body)
    FROM project_comments c
    WHERE d.source_type = 'project_comment' AND d.source_id = c.id AND c.project_id = source_key;
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION mytodos_remove_project_search_documents() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM search_documents WHERE project_id = OLD.id;
  RETURN OLD;
END
$$;

-- Populate existing rows while the migration transaction holds the source
-- table locks. This prevents a write from slipping between the backfill and
-- trigger installation; later writes are mirrored by triggers.
LOCK TABLE tasks, comments, days, projects, project_pages, project_comments
  IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO search_documents
SELECT 'task', t.id, COALESCE(t.owner_id, t.user_id), t.project_id, t.title,
       mytodos_search_plain_text(t.note), t.updated_at,
       to_tsvector('simple', t.title || ' ' || mytodos_search_plain_text(t.note))
FROM tasks t ON CONFLICT (source_type, source_id) DO NOTHING;
INSERT INTO search_documents
SELECT 'comment', c.id, COALESCE(t.owner_id, t.user_id), t.project_id, t.title,
       mytodos_search_plain_text(c.text), c.created_at::timestamptz,
       to_tsvector('simple', t.title || ' ' || mytodos_search_plain_text(c.text))
FROM comments c JOIN tasks t ON t.id = c.task_id ON CONFLICT (source_type, source_id) DO NOTHING;
INSERT INTO search_documents
SELECT 'day_note', d.user_id || ':' || d.work_date, d.user_id, NULL, d.work_date,
       mytodos_search_plain_text(d.notes), NOW(),
       to_tsvector('simple', d.work_date || ' ' || mytodos_search_plain_text(d.notes))
FROM days d ON CONFLICT (source_type, source_id) DO NOTHING;
INSERT INTO search_documents
SELECT 'project', p.id, p.user_id, p.id, p.name,
       mytodos_search_plain_text(p.description), p.updated_at,
       to_tsvector('simple', p.name || ' ' || mytodos_search_plain_text(p.description))
FROM projects p ON CONFLICT (source_type, source_id) DO NOTHING;
INSERT INTO search_documents
SELECT 'project_page', pp.id, p.user_id, pp.project_id, pp.title,
       mytodos_search_plain_text(pp.content), pp.updated_at,
       to_tsvector('simple', pp.title || ' ' || mytodos_search_plain_text(pp.content))
FROM project_pages pp JOIN projects p ON p.id = pp.project_id ON CONFLICT (source_type, source_id) DO NOTHING;
INSERT INTO search_documents
SELECT 'project_comment', pc.id, pc.user_id, pc.project_id, p.name,
       mytodos_search_plain_text(pc.text), pc.created_at::timestamptz,
       to_tsvector('simple', p.name || ' ' || mytodos_search_plain_text(pc.text))
FROM project_comments pc JOIN projects p ON p.id = pc.project_id ON CONFLICT (source_type, source_id) DO NOTHING;


CREATE TRIGGER search_tasks_sync AFTER INSERT OR UPDATE OR DELETE ON tasks
  FOR EACH ROW EXECUTE FUNCTION mytodos_sync_search_document();
CREATE TRIGGER search_comments_sync AFTER INSERT OR UPDATE OR DELETE ON comments
  FOR EACH ROW EXECUTE FUNCTION mytodos_sync_search_document();
CREATE TRIGGER search_days_sync AFTER INSERT OR UPDATE OR DELETE ON days
  FOR EACH ROW EXECUTE FUNCTION mytodos_sync_search_document();
CREATE TRIGGER search_projects_sync AFTER INSERT OR UPDATE OR DELETE ON projects
  FOR EACH ROW EXECUTE FUNCTION mytodos_sync_search_document();
CREATE TRIGGER search_project_pages_sync AFTER INSERT OR UPDATE OR DELETE ON project_pages
  FOR EACH ROW EXECUTE FUNCTION mytodos_sync_search_document();
CREATE TRIGGER search_project_comments_sync AFTER INSERT OR UPDATE OR DELETE ON project_comments
  FOR EACH ROW EXECUTE FUNCTION mytodos_sync_search_document();

CREATE TRIGGER search_project_membership_cleanup AFTER DELETE ON projects
  FOR EACH ROW EXECUTE FUNCTION mytodos_remove_project_search_documents();
