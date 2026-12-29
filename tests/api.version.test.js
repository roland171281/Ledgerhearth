'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { startTestServer } = require('./helpers/test-server');
const { recordAppVersion } = require('../server/version');
const pkg = require('../package.json');

test('Version API: public, secret-free and reports schema compatibility', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(srv.baseUrl + '/api/version');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.appVersion, pkg.version);
    assert.equal(data.schemaVersion, '024');
    assert.equal(data.schemaVersionId, '024_project_description_attachments');
    assert.equal(data.latestSchemaVersion, '024');
    assert.equal(data.latestSchemaVersionId, '024_project_description_attachments');
    assert.equal(data.minCompatibleSchema, '001');
    assert.equal(data.database, 'pglite');
    assert.equal(data.compatible, true);
    assert.equal(res.headers.get('set-cookie'), null, 'version endpoint must stay unauthenticated');
    assert.equal(typeof data.commit === 'string' || data.commit === null, true);
    assert.equal(typeof data.buildTime === 'string' || data.buildTime === null, true);
    assert.equal(Object.hasOwn(data, 'sessionSecret'), false);
    assert.equal(Object.hasOwn(data, 'password'), false);

    // The app records the last started app version, but package.json stays the
    // source of truth for the public contract.
    await recordAppVersion(srv.db);
    const meta = await srv.db.query("SELECT value FROM app_meta WHERE key = 'app_version'");
    assert.equal(meta.rows[0].value, pkg.version);
    const afterRecord = await (await fetch(srv.baseUrl + '/api/version')).json();
    assert.equal(afterRecord.recordedAppVersion, pkg.version);
  } finally {
    await srv.close();
  }
});


test('Version API: missing schema metadata is reported as unknown, not compatible', async () => {
  const srv = await startTestServer();
  try {
    await srv.db.query("DELETE FROM app_meta WHERE key = 'schema_version'");
    const data = await (await fetch(srv.baseUrl + '/api/version')).json();
    assert.equal(data.schemaVersion, null);
    assert.equal(data.schemaVersionId, null);
    assert.equal(data.compatible, null);
  } finally {
    await srv.close();
  }
});
