'use strict';

const { createDatabase } = require('./db');
const { createApp } = require('./app');

async function main() {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  const db = createDatabase();

  await db.initSchema();

  const { server, store, close } = createApp({ db });

  // Optional: Initial-User aus Umgebungsvariablen anlegen (idempotent)
  const bootUser = process.env.BOOTSTRAP_USER;
  const bootPass = process.env.BOOTSTRAP_PASSWORD;
  if (bootUser && bootPass) {
    const existing = await store.getUserByUsername(bootUser);
    if (!existing) {
      await store.createUser({
        username: bootUser,
        displayName: process.env.BOOTSTRAP_DISPLAY_NAME || bootUser,
        password: bootPass,
      });
      console.log(`[myTODOs] Bootstrap-Benutzer "${bootUser}" angelegt.`);
    }
  }

  await new Promise((resolve) => server.listen(port, host, resolve));
  console.log(`[myTODOs] Server läuft auf http://${host}:${port} (DB: ${db.getMode()})`);

  const shutdown = async () => {
    console.log('\n[myTODOs] Fahre herunter...');
    await close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[myTODOs] Start fehlgeschlagen:', err);
  process.exit(1);
});
