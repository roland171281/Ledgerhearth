'use strict';

const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

// Map legacy marker IDs from pre-migrator databases so they are not re-applied.
const LEGACY_MARKERS = {
  '002_priority_invert': 'priority-scale-invert',
};

/**
 * Applies numbered SQL migrations in `server/db/migrations/*.sql` idempotently,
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

  const files = fs.readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+_.*\.sql$/i.test(f))
    .sort();

  const existingR = await query('SELECT id FROM schema_migrations');
  const applied = new Set(existingR.rows.map((r) => r.id));

  for (const file of files) {
    const id = file.replace(/\.sql$/i, '');
    if (applied.has(id)) continue;

    const legacy = LEGACY_MARKERS[id];
    if (legacy && applied.has(legacy)) {
      await query('INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
      applied.add(id);
      continue;
    }

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    await transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query('INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
    });
    applied.add(id);
  }
}

module.exports = { runMigrations };
