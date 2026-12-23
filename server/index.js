'use strict';

const { createDatabase } = require('./db');
const { createApp } = require('./app');
const { recordAppVersion } = require('./version');

async function main() {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  const db = createDatabase();

  await db.initSchema();
  await recordAppVersion(db);

  const { server, store, close } = createApp({ db });
  // Idempotent derived-index repair/backfill after schema upgrades.
  await store.backfillLinks();

  // Optional: create initial user from environment variables (idempotent)
  const bootUser = process.env.BOOTSTRAP_USER;
  const bootPass = process.env.BOOTSTRAP_PASSWORD;
  if (bootUser && bootPass) {
    const existing = await store.getUserByUsername(bootUser);
    if (!existing) {
      await store.createUser({
        username: bootUser,
        displayName: process.env.BOOTSTRAP_DISPLAY_NAME || bootUser,
        password: bootPass,
        role: 'admin',
      });
      console.log(`[Ledgerhearth] Bootstrap user "${bootUser}" created.`);
    }
  }

  await new Promise((resolve) => server.listen(port, host, resolve));
  console.log(`[Ledgerhearth] Server running at http://${host}:${port} (DB: ${db.getMode()})`);

  const shutdown = async () => {
    console.log('\n[Ledgerhearth] Shutting down...');
    await close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[Ledgerhearth] Startup failed:', err);
  process.exit(1);
});
