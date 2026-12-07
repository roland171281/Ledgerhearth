-- Per-user appearance preferences (synced across devices).
-- locale was added in 003; theme/accent live here so the UI can restore them on any client.
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT 'light';
ALTER TABLE users ADD COLUMN IF NOT EXISTS accent TEXT NOT NULL DEFAULT '';
