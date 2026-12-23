'use strict';

/** Rebuilds the derived internal-link index idempotently for existing content. */

const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');

async function main() {
  const db = createDatabase();
  try {
    await db.initSchema();
    const store = createStore(db);
    const stats = await store.backfillLinks();
    console.log(`[Ledgerhearth] Link-Backfill: ${stats.tasks} Aufgaben, ${stats.projects} Projekte, ${stats.pages} Seiten, ${stats.links} Links.`);
  } finally {
    await db.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[Ledgerhearth] Link-Backfill fehlgeschlagen:', err);
    process.exitCode = 1;
  });
}

module.exports = { main };
