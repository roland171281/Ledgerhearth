'use strict';

const fs = require('fs');
const path = require('path');

const SCHEMA_PATH = path.join(__dirname, 'sql', '001_init.sql');

/**
 * Create a database adapter backed by either pg.Pool (DATABASE_URL)
 * or @electric-sql/pglite (local dev/test fallback when DATABASE_URL is unset).
 */
function createDatabase(options = {}) {
  const databaseUrl = options.databaseUrl !== undefined ? options.databaseUrl : process.env.DATABASE_URL;
  const pgliteDir = options.pgliteDir !== undefined ? options.pgliteDir : (process.env.PGLITE_DIR || path.join(process.cwd(), 'data', 'pg-dev'));

  let mode = null;
  let pool = null;
  let pglite = null;
  let initPromise = null;

  async function ensureConnected() {
    if (mode) return;
    if (databaseUrl) {
      const { Pool } = require('pg');
      pool = new Pool({ connectionString: databaseUrl });
      mode = 'pg';
      return;
    }

    let PGlite;
    try {
      ({ PGlite } = require('@electric-sql/pglite'));
    } catch (err) {
      throw new Error(
        'DATABASE_URL ist nicht gesetzt und @electric-sql/pglite ist nicht installiert. ' +
        'Für Produktion DATABASE_URL setzen; für lokalen Dev-Modus npm install ausführen.'
      );
    }

    if (pgliteDir !== 'memory://') {
      fs.mkdirSync(pgliteDir, { recursive: true });
      pglite = new PGlite(pgliteDir);
    } else {
      pglite = new PGlite();
    }
    await pglite.waitReady;
    mode = 'pglite';
  }

  async function initSchema() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      await ensureConnected();
      const ddl = fs.readFileSync(SCHEMA_PATH, 'utf8');
      if (mode === 'pg') {
        await pool.query(ddl);
      } else {
        await pglite.exec(ddl);
      }
      // Migration: Prioritäts-Semantik gedreht (P1 = kritisch ... P5 = niedrig).
      // Einmalig pro Datenbank (Marker in schema_migrations):
      //  1. Legacy-Werte (>5 bzw. 0) auf die alte Skala 1–5 normieren
      //  2. alle Werte spiegeln (6 - p), damit hohe alte Prios zu kritischen neuen werden
      await (mode === 'pg'
        ? pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())')
        : pglite.query('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())'));
      const migDone = mode === 'pg'
        ? await pool.query('SELECT 1 FROM schema_migrations WHERE id = $1', ['priority-scale-invert'])
        : await pglite.query('SELECT 1 FROM schema_migrations WHERE id = $1', ['priority-scale-invert']);
      if (!migDone.rows || !migDone.rows.length) {
        const mig = (sql, params) => (mode === 'pg' ? pool.query(sql, params) : pglite.query(sql, params));
        await mig('UPDATE tasks SET priority = 1 WHERE priority < 1');
        await mig('UPDATE tasks SET priority = LEAST(5, ROUND(priority / 2.0)::SMALLINT) WHERE priority > 5');
        await mig('UPDATE tasks SET priority = 6 - priority');
        await mig('INSERT INTO schema_migrations (id) VALUES ($1)', ['priority-scale-invert']);
      }
    })();
    try {
      await initPromise;
    } catch (err) {
      initPromise = null;
      throw err;
    }
  }

  async function query(sql, params = []) {
    await ensureConnected();
    if (mode === 'pg') {
      return pool.query(sql, params);
    }
    const res = await pglite.query(sql, params);
    return { rows: res.rows || [], rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0) };
  }

  async function transaction(fn) {
    await ensureConnected();
    if (mode === 'pg') {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({
          query: (sql, params = []) => client.query(sql, params),
        });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try { await client.query('ROLLBACK'); } catch {}
        throw err;
      } finally {
        client.release();
      }
    }

    return pglite.transaction(async (tx) => fn({
      query: async (sql, params = []) => {
        const res = await tx.query(sql, params);
        return { rows: res.rows || [], rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0) };
      },
    }));
  }

  async function close() {
    if (pool) {
      await pool.end();
      pool = null;
    }
    if (pglite) {
      await pglite.close();
      pglite = null;
    }
    mode = null;
    initPromise = null;
  }

  function getMode() {
    return mode || (databaseUrl ? 'pg' : 'pglite');
  }

  return { initSchema, query, transaction, close, getMode };
}

module.exports = { createDatabase };
