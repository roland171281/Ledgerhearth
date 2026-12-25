'use strict';

const { execFileSync } = require('child_process');
const { getEnv } = require('./config/env');
const path = require('path');
const pkg = require('../package.json');
const {
  listMigrationFiles,
  migrationNumber,
  latestSchemaVersion,
  latestSchemaVersionId,
} = require('./db/migrator');

const APP_VERSION = pkg.version;

function readGitCommit() {
  if (getEnv('MYTODOS_COMMIT')) return String(getEnv('MYTODOS_COMMIT')).trim();
  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
      cwd: path.join(__dirname, '..'),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() || null;
  } catch {
    return null;
  }
}

const COMMIT = readGitCommit();
const BUILD_TIME = getEnv('MYTODOS_BUILD_TIME') || null;

function minCompatibleSchema() {
  const files = listMigrationFiles();
  const first = files[0];
  return first ? String(migrationNumber(first)).padStart(3, '0') : '000';
}

async function readMeta(db) {
  try {
    const res = await db.query(
      "SELECT key, value FROM app_meta WHERE key IN ('schema_version', 'app_version', 'app_commit', 'app_build_time')"
    );
    return new Map(res.rows.map((row) => [row.key, row.value]));
  } catch (err) {
    // Only a missing table is an expected early-bootstrap state. Real database
    // errors must stay visible instead of being reported as "compatible".
    if (err && (err.code === '42P01' || /relation .*app_meta.* does not exist/i.test(err.message || ''))) {
      return new Map();
    }
    throw err;
  }
}

/** Migration id for an actual numeric schema version, e.g. "008" -> "008_app_meta". */
function schemaIdForVersion(version) {
  if (version === null || version === undefined) return null;
  const file = listMigrationFiles().find((name) => {
    const match = name.match(/^(\d+)_/);
    return match && String(Number(match[1])).padStart(3, '0') === String(version);
  });
  return file ? file.replace(/\.(?:sql|js)$/i, '') : null;
}

/** Records the app version that last started against this database. */
async function recordAppVersion(db) {
  const entries = [['app_version', APP_VERSION]];
  if (COMMIT) entries.push(['app_commit', COMMIT]);
  if (BUILD_TIME) entries.push(['app_build_time', BUILD_TIME]);
  for (const [key, value] of entries) {
    await db.query(
      `INSERT INTO app_meta (key, value, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, value]
    );
  }
}

/** Public version contract for the footer and the admin System tab. */
async function getVersionInfo(db) {
  const meta = await readMeta(db);
  const schemaVersion = meta.get('schema_version') || null;
  const latest = latestSchemaVersion();
  const schemaNumber = schemaVersion === null ? null : Number(schemaVersion);
  const compatible = schemaNumber === null ? null : schemaNumber <= Number(latest);
  return {
    appVersion: APP_VERSION,
    recordedAppVersion: meta.get('app_version') || null,
    recordedCommit: meta.get('app_commit') || null,
    recordedBuildTime: meta.get('app_build_time') || null,
    commit: COMMIT,
    buildTime: BUILD_TIME,
    schemaVersion,
    schemaVersionId: schemaIdForVersion(schemaVersion),
    latestSchemaVersion: latest,
    latestSchemaVersionId: latestSchemaVersionId(),
    // Oldest schema this app can migrate from; it is not the current schema.
    minCompatibleSchema: minCompatibleSchema(),
    database: db.getMode ? db.getMode() : null,
    compatible,
  };
}

module.exports = {
  APP_VERSION,
  COMMIT,
  BUILD_TIME,
  recordAppVersion,
  getVersionInfo,
  minCompatibleSchema,
};
