-- 004 introduced a non-empty theme default, which would override a user's
-- local (localStorage) preference on first login. Treat it as "not chosen".
UPDATE users SET theme = '' WHERE theme = 'light';
ALTER TABLE users ALTER COLUMN theme SET DEFAULT '';
