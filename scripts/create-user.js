#!/usr/bin/env node
'use strict';

const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');

async function main() {
  const args = process.argv.slice(2);
  const withToken = args.includes('--token');
  const pos = args.filter((a) => !a.startsWith('--'));
  const [username, password, displayName] = pos;

  if (!username || !password) {
    console.error('Verwendung: node scripts/create-user.js <username> <password> [displayName] [--token]');
    process.exit(1);
  }

  const db = createDatabase();
  await db.initSchema();
  const store = createStore(db);

  try {
    const user = await store.createUser({ username, password, displayName: displayName || username });
    console.log(`Benutzer angelegt: ${user.username} (id=${user.id})`);
    if (withToken) {
      const tok = await store.createApiToken(user.id, 'CLI');
      console.log(`API-Token (nur einmal sichtbar): ${tok.token}`);
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Fehler:', err.message);
  process.exit(1);
});
