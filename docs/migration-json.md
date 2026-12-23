# Migrating legacy local data

The original single-user version stored everything in `data/data.json` and
`data/attachments/`. The current server-backed version stores tasks in
PostgreSQL and images in the database.

Use this migration only when moving from the legacy local version.

## What the script does

`scripts/migrate-json-to-pg.js`:

- creates or reuses the target user
- imports the tag registry
- imports tasks, subtasks, comments, work logs, and diary data
- copies referenced attachment files into the database
- rewrites `appimg:///<file>` references in task, subtask, and day notes to
  `/api/attachments/<id>`
- skips items that already exist, so it can be run again

The script is idempotent for already imported IDs/attachments.

## Before you start

1. Create a **backup** of the current database.
2. Copy `data/data.json` and, if present, `data/attachments/`.
3. Make sure the target user exists or provide `--password` so the script can
   create it.
4. Stop writes to the legacy instance.

## Local migration

```sh
node scripts/migrate-json-to-pg.js \
  --user roland \
  --password "<password>" \
  --file data/data.json \
  --attachments data/attachments
```

Without `--attachments`, the script looks next to the JSON file for an
`attachments` directory.

If the user already exists, omit `--password`:

```sh
node scripts/migrate-json-to-pg.js --user roland --file data/data.json
```

## Migration inside the container

Copy the files into the running app container:

```sh
podman compose cp data/data.json app:/tmp/data.json
podman compose cp data/attachments app:/tmp/attachments
```

Run the migration:

```sh
podman compose exec app node scripts/migrate-json-to-pg.js \
  --user roland \
  --password "<password>" \
  --file /tmp/data.json \
  --attachments /tmp/attachments
```

## Options

| Option | Meaning |
|---|---|
| `--user <name>` | Target user (required) |
| `--password <pw>` | Create the user if missing |
| `--display-name <name>` | Display name when creating |
| `--file <path>` | Path to `data.json` (default `data/data.json`) |
| `--attachments <dir>` | Attachment directory |

Run `node scripts/migrate-json-to-pg.js` without arguments for the current usage
text.

## Verify

- Log in as the migrated user.
- Check task counts and a sample task with an image.
- Open the diary for a day with work logs.
- Check that legacy `appimg:///...` references are gone:

```sh
podman compose exec db psql -U mytodos -d mytodos \
  -c "SELECT count(*) FROM tasks WHERE note LIKE '%appimg://%';"
```

The expected count is `0`.

## Rollback

There is no automatic rollback. Restore the database backup taken before the
migration, or remove the migrated user/data in a controlled environment.

## Notes

- Attachments that no longer exist are skipped; the task/note import continues.
- Unused tags from the registry are still imported.
- Re-running is safe but does not update existing records.
- Do not use `scripts/seed-test-data.js` against production.
