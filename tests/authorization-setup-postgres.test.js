'use strict';

/** PostgreSQL concurrency test for one-time administrator setup. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { Client } = require('pg');
const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');

const connectionString = process.env.AUTHORIZATION_DATABASE_URL;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function waitForSetupLock(db, applicationName, expected) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const result = await db.query(
      "SELECT COUNT(*)::int AS waiting FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock' AND query LIKE '%pg_advisory_xact_lock%'",
      [applicationName]
    );
    if (Number(result.rows[0].waiting) >= expected) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('Initial administrator setup requests did not contend on the setup lock');
}

async function withIsolatedStore(run) {
  const admin = new Client({ connectionString });
  const schema = `authorization_setup_${randomBytes(6).toString('hex')}`;
  const applicationName = `setup-race-${schema}`;
  let db;
  await admin.connect();
  try {
    const version = await admin.query('SELECT current_setting($1)::int AS version', ['server_version_num']);
    assert.ok(Number(version.rows[0].version) >= 170000, 'PostgreSQL 17 or newer is required');
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const isolatedUrl = new URL(connectionString);
    isolatedUrl.searchParams.set('application_name', applicationName);
    isolatedUrl.searchParams.set('options', `-csearch_path=${schema}`);
    db = createDatabase({ databaseUrl: isolatedUrl.toString() });
    await db.initSchema();
    await run({ db, store: createStore(db), applicationName });
  } finally {
    if (db) await db.close();
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
  }
}

test('PostgreSQL serializes concurrent first-admin setup requests', {
  skip: !connectionString && process.env.CI !== 'true',
}, async () => {
  assert.ok(connectionString, 'AUTHORIZATION_DATABASE_URL must be set in CI');
  await withIsolatedStore(async ({ db, store, applicationName }) => {
    const release = deferred();
    const entered = deferred();
    const holder = db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['auth-initial-setup']);
      entered.resolve();
      await release.promise;
    });
    holder.catch(entered.reject);
    await entered.promise;
    const attempts = [
      store.createInitialAdmin({ username: 'first-admin', password: 'secret' }),
      store.createInitialAdmin({ username: 'second-admin', password: 'secret' }),
    ];
    try {
      await waitForSetupLock(db, applicationName, 2);
    } finally {
      release.resolve();
      await holder.catch(() => {});
      await Promise.allSettled(attempts);
    }
    const results = await Promise.all(attempts);
    assert.deepEqual(results.map(Boolean).sort(), [false, true]);
    assert.equal(await store.countUsers(), 1);
    assert.equal(await store.countActiveAdmins(), 1);
  });
});

test('PostgreSQL serializes ordinary user creation with first-admin setup', {
  skip: !connectionString && process.env.CI !== 'true',
}, async () => {
  assert.ok(connectionString, 'AUTHORIZATION_DATABASE_URL must be set in CI');
  await withIsolatedStore(async ({ db, store, applicationName }) => {
    const release = deferred();
    const entered = deferred();
    const holder = db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['auth-initial-setup']);
      entered.resolve();
      await release.promise;
    });
    holder.catch(entered.reject);
    await entered.promise;
    const creation = store.createUser({ username: 'operator-admin', password: 'secret', role: 'admin' });
    try {
      await waitForSetupLock(db, applicationName, 1);
    } finally {
      release.resolve();
      await holder.catch(() => {});
      await Promise.allSettled([creation]);
    }
    assert.ok(await creation);
    assert.equal(await store.createInitialAdmin({ username: 'web-admin', password: 'secret' }), null);
    assert.equal(await store.countUsers(), 1);
    assert.equal(await store.countActiveAdmins(), 1);
  });
});

test('PostgreSQL gives exactly one administrator to concurrent automatic setup paths', {
  skip: !connectionString && process.env.CI !== 'true',
}, async () => {
  assert.ok(connectionString, 'AUTHORIZATION_DATABASE_URL must be set in CI');
  await withIsolatedStore(async ({ db, store, applicationName }) => {
    const release = deferred();
    const entered = deferred();
    const holder = db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['auth-initial-setup']);
      entered.resolve();
      await release.promise;
    });
    holder.catch(entered.reject);
    await entered.promise;
    const automatic = store.createUserWithFirstAdminRole({ username: 'cli-first', password: 'secret' });
    const setup = store.createInitialAdmin({ username: 'web-first', password: 'secret' });
    try {
      await waitForSetupLock(db, applicationName, 2);
    } finally {
      release.resolve();
      await holder.catch(() => {});
      await Promise.allSettled([automatic, setup]);
    }
    const [automaticUser, setupUser] = await Promise.all([automatic, setup]);
    if (setupUser) {
      assert.equal(automaticUser.role, 'member');
      assert.equal(setupUser.role, 'admin');
    } else {
      assert.equal(automaticUser.role, 'admin');
    }
    assert.equal(await store.countUsers(), setupUser ? 2 : 1);
    assert.equal(await store.countActiveAdmins(), 1);
  });
});
