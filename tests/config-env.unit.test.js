'use strict';

/** Regression tests for Ledgerhearth environment aliases and precedence. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { getEnv } = require('../server/config/env');

test('renamed environment variables take precedence over legacy names', () => {
  assert.equal(getEnv('MYTODOS_BACKUP_DIR', '/default', {
    LEDGERHEARTH_BACKUP_DIR: '/new',
    MYTODOS_BACKUP_DIR: '/old',
  }), '/new');
});

test('legacy environment variables and defaults remain supported', () => {
  assert.equal(getEnv('MYTODOS_BACKUP_DIR', '/default', { MYTODOS_BACKUP_DIR: '/old' }), '/old');
  assert.equal(getEnv('MYTODOS_BACKUP_DIR', '/default', {}), '/default');
});

test('an explicitly empty renamed variable suppresses the legacy value', () => {
  assert.equal(getEnv('MYTODOS_UPDATE_TOKEN', 'default', {
    LEDGERHEARTH_UPDATE_TOKEN: '',
    MYTODOS_UPDATE_TOKEN: 'old-token',
  }), '');
});
