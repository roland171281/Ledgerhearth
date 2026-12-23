'use strict';

/** Bridges Playwright's browser coverage into the shared C8 V8 report. */

const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PROJECT_ROOT = path.resolve(__dirname, '../..');

/** Starts Chromium JavaScript coverage when the Node coverage run is active. */
async function startBrowserCoverage(page) {
  if (!process.env.NODE_V8_COVERAGE) return false;
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  return true;
}

/** Writes first-party Chromium coverage in the V8 format consumed by c8. */
async function saveBrowserCoverage(page) {
  const entries = await page.coverage.stopJSCoverage();
  const result = entries.map((entry, index) => {
    const sourcePath = resolveApplicationScript(entry.url);
    if (!sourcePath) return null;
    return {
      scriptId: String(index + 1),
      url: pathToFileURL(sourcePath).href,
      functions: entry.functions,
    };
  }).filter(Boolean);

  if (result.length === 0) return;
  await fs.mkdir(process.env.NODE_V8_COVERAGE, { recursive: true });
  const filename = `browser-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`;
  await fs.writeFile(path.join(process.env.NODE_V8_COVERAGE, filename), JSON.stringify({
    result,
    timestamp: Date.now(),
  }));
}

function resolveApplicationScript(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  let relativePath;
  try {
    relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  } catch {
    return null;
  }
  if (!relativePath.startsWith('js/') || relativePath.includes('..')) return null;
  const sourcePath = path.resolve(PROJECT_ROOT, 'public', relativePath);
  return sourcePath.startsWith(path.join(PROJECT_ROOT, 'public', 'js') + path.sep) ? sourcePath : null;
}

module.exports = { startBrowserCoverage, saveBrowserCoverage };
