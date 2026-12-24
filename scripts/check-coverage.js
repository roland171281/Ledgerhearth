'use strict';

/** Checks that Node, Chromium, and Electron contributed executable source. */

const fs = require('node:fs');
const path = require('node:path');
const {
  parseLcov,
  validateAuthorizationCoverage,
  validateExecutedSentinels,
  validateAuthorizationInventory,
  validateAuthorizationConfig,
  REVIEWED_AUTHORIZATION_SOURCES,
} = require('./authorization-coverage');

const reportPath = path.resolve(__dirname, '../coverage/lcov.info');
const source = fs.readFileSync(reportPath, 'utf8');
const records = parseLcov(source);

validateExecutedSentinels(records, ['server/app.js', 'public/js/main.js', 'desktop/ipc.js']);

const manifestPath = path.resolve(__dirname, 'authorization-coverage-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
validateAuthorizationCoverage(manifest, records, path.resolve(__dirname, '..'));
validateAuthorizationInventory(manifest, REVIEWED_AUTHORIZATION_SOURCES, path.resolve(__dirname, '..'));
const c8ManifestPath = path.resolve(__dirname, '../.c8-authorization.json');
const c8Manifest = JSON.parse(fs.readFileSync(c8ManifestPath, 'utf8'));
validateAuthorizationConfig(c8Manifest, manifest);

process.stdout.write(`Coverage report verified: Node, browser, and desktop sources have executed lines (${reportPath}).\n`);
