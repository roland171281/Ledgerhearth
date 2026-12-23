'use strict';

/** Checks that Node, Chromium, and Electron contributed executable source. */

const fs = require('node:fs');
const path = require('node:path');

const reportPath = path.resolve(__dirname, '../coverage/lcov.info');
const source = fs.readFileSync(reportPath, 'utf8');
const records = source.split(/(?=^SF:)/m);

for (const requiredFile of ['server/app.js', 'public/js/main.js', 'desktop/ipc.js']) {
  const record = records.find((item) => item.startsWith(`SF:${requiredFile}\n`));
  const lineHits = Number(record?.match(/^LH:(\d+)$/m)?.[1] ?? 0);
  if (!record || lineHits === 0) {
    throw new Error(`Coverage report is missing executed lines for ${requiredFile}: ${reportPath}`);
  }
}

process.stdout.write(`Coverage report verified: Node, browser, and desktop sources have executed lines (${reportPath}).\n`);
