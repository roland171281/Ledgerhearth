// Verifies the bounded source header and exported-function documentation checks.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { hasModuleHeader, exportedFunctionsWithoutJsDoc } = require('../scripts/source-documentation-checks');

test('Module headers allow shebangs and strict mode before the description', () => {
  assert.equal(hasModuleHeader('#!/usr/bin/env node\n\n"use strict";\n/** Tool description. */', '.js'), true);
  assert.equal(hasModuleHeader('\n#!/usr/bin/env node\n/** Tool description. */', '.js'), false);
  assert.equal(hasModuleHeader('/*! Copyright notice. */\nconst value = 1;', '.js'), true);
  assert.equal(hasModuleHeader('#!/usr/bin/env node\n"use strict";\nconst value = 1;', '.js'), false);
});

test('JSDoc check covers named sync and async exported functions', () => {
  const source = [
    '/** Synchronous public API. */',
    'export function runTask() {}',
    '/** Asynchronous public API. */',
    'export async function saveTask() {}',
  ].join('\n');
  assert.deepEqual(exportedFunctionsWithoutJsDoc(source), []);
});

test('JSDoc check requires a direct JSDoc block for each supported export', () => {
  const source = [
    '/* Ordinary comment is not JSDoc. */',
    'export function missingDocs() {}',
    '/** Not direct because code intervenes. */',
    'const localValue = 1;',
    'export async function alsoMissing() {}',
  ].join('\n');
  assert.deepEqual(exportedFunctionsWithoutJsDoc(source), ['missingDocs', 'alsoMissing']);
});

test('Unsupported export forms are left outside automatic function coverage', () => {
  const source = [
    'const callback = () => {};',
    'export const publicCallback = () => {};',
    'export { callback as namedCallback };',
    'module.exports = { callback };',
    'exports.callback = callback;',
  ].join('\n');
  assert.deepEqual(exportedFunctionsWithoutJsDoc(source), []);
});
