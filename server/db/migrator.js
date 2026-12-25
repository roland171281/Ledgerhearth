'use strict';

const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

// Map legacy marker IDs from pre-migrator databases so they are not re-applied.
const LEGACY_MARKERS = {
  '002_priority_invert': 'priority-scale-invert',
};

function listMigrationFiles() {
  return fs.readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+_.*\.(?:sql|js)$/i.test(f))
    .sort();
}

/** Numeric schema version of a migration id/file, or null for legacy markers. */
function migrationNumber(id) {
  const match = String(id || '').match(/^(\d+)_/);
  return match ? Number(match[1]) : null;
}

/** Latest schema version shipped with this app, e.g. "008". */
function latestSchemaVersion() {
  const files = listMigrationFiles();
  const last = files[files.length - 1];
  return last ? String(migrationNumber(last)).padStart(3, '0') : '000';
}

/** Latest migration id shipped with this app, e.g. "008_app_meta". */
function latestSchemaVersionId() {
  const files = listMigrationFiles();
  return files.length ? files[files.length - 1].replace(/\.(?:sql|js)$/i, '') : null;
}

/**
 * Applies numbered SQL and JavaScript migrations in `server/db/migrations/` idempotently,
 * recording applied IDs in `schema_migrations`.
 *
 * Each migration and its marker insert run inside one transaction, so a
 * partially applied migration can never leave the schema in a mixed state
 * (important for non-idempotent data migrations such as 002_priority_invert).
 */
async function runMigrations({ transaction, query }) {
  await query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())'
  );

  const files = listMigrationFiles();

  const existingR = await query('SELECT id FROM schema_migrations');
  const applied = new Set(existingR.rows.map((r) => r.id));

  // Refuse to run an older app against a newer database. Downgrades are not
  // safe because migrations are forward-only; restore a backup instead.
  const latest = Number(latestSchemaVersion());
  const appliedNumbers = [...applied].map(migrationNumber).filter((n) => n !== null);
  const appliedLatest = appliedNumbers.length ? Math.max(...appliedNumbers) : 0;
  if (appliedLatest > latest) {
    throw new Error(
      `Database schema ${String(appliedLatest).padStart(3, '0')} is newer than this app supports ` +
      `(latest ${String(latest).padStart(3, '0')}). Upgrade the app before starting.`
    );
  }

  for (const file of files) {
    const id = file.replace(/\.(?:sql|js)$/i, '');
    if (applied.has(id)) continue;

    const legacy = LEGACY_MARKERS[id];
    if (legacy && applied.has(legacy)) {
      await query('INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
      applied.add(id);
      continue;
    }

    const migrationPath = path.join(MIGRATIONS_DIR, file);
    await transaction(async (tx) => {
      if (/\.js$/i.test(file)) {
        const migrate = require(migrationPath);
        await migrate(tx);
      } else {
        await tx.exec(fs.readFileSync(migrationPath, 'utf8'));
      }
      await tx.query('INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
    });
    applied.add(id);
  }

  // The migrator owns schema_version: app code must never write it.
  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO app_meta (key, value, updated_at)
       VALUES ('schema_version', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [latestSchemaVersion()]
    );
  });
}

module.exports = {
  runMigrations,
  listMigrationFiles,
  migrationNumber,
  latestSchemaVersion,
  latestSchemaVersionId,
};
