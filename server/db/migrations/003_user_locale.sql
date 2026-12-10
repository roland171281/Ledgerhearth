-- Add per-user UI locale preference (e.g. 'de', 'en')
ALTER TABLE users ADD COLUMN IF NOT EXISTS locale TEXT NOT NULL DEFAULT 'de';
