'use strict';

/** Regression checks for the Playwright-to-C8 coverage bridge. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { startBrowserCoverage, saveBrowserCoverage } = require('./helpers/browser-coverage');

test('browser coverage serializes first-party scripts as C8-compatible V8 entries', async () => {
  const previousDirectory = process.env.NODE_V8_COVERAGE;
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mytodos-browser-coverage-'));
  let startedOptions;
  let stopped = false;
  const page = {
    coverage: {
      async startJSCoverage(options) { startedOptions = options; },
      async stopJSCoverage() {
        stopped = true;
        return [
          { url: 'http://127.0.0.1:3000/js/main.js?v=1', functions: [{ functionName: 'main', ranges: [], isBlockCoverage: true }] },
          { url: 'http://127.0.0.1:3000/vendor/lib.js', functions: [] },
        ];
      },
    },
  };

  try {
    process.env.NODE_V8_COVERAGE = directory;
    assert.equal(await startBrowserCoverage(page), true);
    assert.deepEqual(startedOptions, { resetOnNavigation: false });
    await saveBrowserCoverage(page);
    assert.equal(stopped, true);

    const [filename] = await fs.readdir(directory);
    const report = JSON.parse(await fs.readFile(path.join(directory, filename), 'utf8'));
    assert.equal(report.result.length, 1);
    assert.equal(fileURLToPath(report.result[0].url), path.resolve(__dirname, '../public/js/main.js'));
    assert.equal(report.result[0].functions[0].functionName, 'main');
  } finally {
    if (previousDirectory === undefined) delete process.env.NODE_V8_COVERAGE;
    else process.env.NODE_V8_COVERAGE = previousDirectory;
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('browser coverage stays inactive during ordinary test runs', async () => {
  const previousDirectory = process.env.NODE_V8_COVERAGE;
  delete process.env.NODE_V8_COVERAGE;
  try {
    assert.equal(await startBrowserCoverage({ coverage: { startJSCoverage() { throw new Error('unexpected'); } } }), false);
  } finally {
    if (previousDirectory !== undefined) process.env.NODE_V8_COVERAGE = previousDirectory;
  }
});
