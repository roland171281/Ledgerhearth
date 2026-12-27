#!/usr/bin/env node
'use strict';

const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');

async function main() {
  const args = process.argv.slice(2);
  const withToken = args.includes('--token');
  const asAdmin = args.includes('--admin');
  const promote = args.includes('--promote');
  const pos = args.filter((a) => !a.startsWith('--'));
  const [username, password, displayName] = pos;

  if (promote) {
    if (!username) {
      console.error('Verwendung: node scripts/create-user.js --promote <username>');
      process.exit(1);
    }
    const db = createDatabase();
    await db.initSchema();
    const store = createStore(db);
    try {
      const user = await store.getUserByUsername(username);
      if (!user) {
        console.error(`Benutzer nicht gefunden: ${username}`);
        process.exit(1);
      }
      await store.setUserRole(user.id, 'admin');
      console.log(`Benutzer zum Admin gemacht: ${user.username} (id=${user.id})`);
    } finally {
      await db.close();
    }
    return;
  }

  if (!username || !password) {
    console.error('Verwendung: node scripts/create-user.js <username> <password> [displayName] [--admin] [--token]');
    console.error('       node scripts/create-user.js --promote <username>');
    process.exit(1);
  }

  const db = createDatabase();
  await db.initSchema();
  const store = createStore(db);

  try {
    const options = {
      username,
      password,
      displayName: displayName || username,
    };
    const user = asAdmin
      ? await store.createUser({ ...options, role: 'admin' })
      : await store.createUserWithFirstAdminRole(options);
    console.log(`Benutzer angelegt: ${user.username} (id=${user.id}, role=${user.role})`);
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
