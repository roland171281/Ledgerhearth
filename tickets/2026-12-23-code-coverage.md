# Code Coverage Measurement

## Status

Implemented; establish and review the first baseline before proposing a CI gate.

## Problem

The project has broad unit, API, static, browser E2E, and desktop test suites,
but it does not measure which application code those tests execute. This makes
coverage gaps difficult to identify and prevents an evidence-based decision
about future minimum coverage requirements.

## Goals

- Measure backend and other Node.js application code across the existing
  process-isolated test runner.
- Measure first-party browser JavaScript exercised by the existing Playwright
  E2E suite.
- Produce a combined, browsable HTML report and machine-readable LCOV output.
- Include unvisited application modules so the report exposes missing tests.
- Keep tests, dependencies, and vendored browser libraries out of the report.
- Establish a baseline before introducing any CI coverage threshold.

## Implementation

- Use C8 to aggregate V8 coverage from the existing Node.js test processes.
- Include every E2E file in the documented runner and the separate desktop
  smoke test in the coverage command.
- Use Playwright's Chromium JavaScript coverage from the shared E2E helper and
  serialize first-party `public/js/` results into C8's V8 coverage input.
- Add regression tests for the browser coverage bridge so its first-party
  filtering and V8 output shape cannot silently drift.
- Add `npm run test:coverage` to run the full suite and create text summary,
  HTML, and LCOV reports under the ignored `coverage/` directory.
- Upload the CI report as a private seven-day artifact without using coverage
  percentages as a build gate.
- Document the scope and command in the development guide.

## Acceptance criteria

- One command runs all existing test suites and emits valid text, HTML, and
  LCOV reports.
- Reports include server and browser application files, including unvisited
  first-party files, while excluding tests and vendored code.
- The report includes executed Electron main-process sources from the desktop
  smoke test.
- Coverage collection does not alter ordinary test runs.
- No CI threshold is added before the initial baseline is reviewed.
- The report documents Playwright's navigation-reset limitation.

## Follow-up

The initial policy is to publish reports without a coverage gate. After the
baseline is reviewed, decide whether to enforce a total-coverage threshold,
gate coverage only for changed lines/files, or prevent total coverage from
falling below an agreed baseline (ratchet). The
aggregate includes browser, Node, desktop, and operational-script files, so
review component-level HTML/LCOV entries before choosing a global gate.
Changed-line gating requires an explicit diff base and additional tooling;
reports uploaded as CI artifacts should remain private because they contain
source code.

## Baseline run (2026-12-23)

The first post-follow-up full coverage run completed successfully on the
Hosting branch, including all 240 tests in 68 runner files, the Electron
desktop smoke, and the Node/browser/desktop LCOV validation.

| Metric | Result |
| --- | ---: |
| Statements | 87.92% (27,304 / 31,053) |
| Lines | 87.92% (27,304 / 31,053) |
| Branches | 73.69% (7,638 / 10,365) |
| Functions | 84.88% (1,573 / 1,853) |

Command: `ELECTRON_BIN=/home/roland/.local/share/pi-node/current/bin/node npm run test:coverage`.
The first run using Electron as the Node test runtime
stalled in `tests/api.auth.test.js`; rerunning with the installed Node 22
runtime completed. Desktop smoke still ran under Electron. No coverage gate
was introduced. The generated `coverage/` report is ignored and local.

## Prioritized coverage work (Terra review, 2026-12-23)

The following seven earlier priorities were implemented in commit `d420977`:

1. **Desktop navigation and IPC security** — extend `tests/desktop.smoke.js`
   to exercise production window navigation and IPC boundaries. Assert that
   same-origin navigation is allowed, cross-origin navigation is blocked, and
   unsupported external protocols never open.
2. **Server startup lifecycle** — add a spawned-process integration test for
   `server/index.js`. Assert first-run bootstrap creates one admin, restart
   keeps that account without duplication, and SIGTERM shuts down cleanly.
3. **Upgrade rollback after failed health checks** — extend
   `tests/upgrade.unit.test.js` or add an integration suite. Assert the verified
   backup and prior version are restored and the failure is reported.
4. **Upgrade client error mapping** — add injected-fetch coverage for
   `server/upgrade-client.js`: disabled service returns 503; network and
   malformed responses map to 502; conflict maps to stable
   `UPGRADE_IN_PROGRESS`.
5. **Task drag and drop state transitions** — extend
   `tests/ui.interactions.e2e.test.js` for working/done tasks dropped into a
   normal list. Assert `list`, `prevList`, `done`, and `completedAt` persist
   after reload.
6. **Code-block keyboard exit behavior** — extend
   `tests/ui.editor-code-highlight.e2e.test.js` for Enter and Control+Enter at
   the code-block end. Assert saved code and the following paragraph survive
   reopen, and undo restores the prior content.
7. **MCP work lifecycle** — extend `tests/mcp.test.js` to start/stop work and
   remove a work log. Assert original-list restoration and persisted hours or
   day removal.

The next five priorities from Terra's follow-up audit were implemented and
included in the baseline above:

1. **PostgreSQL backup integrity and restore** — `tests/upgrade.unit.test.js`
   tampers with a dump, verifies rejection before destructive commands, and
   exercises successful restore and failed `psql`. This exposed and fixed a
   production gap: `scripts/upgrade/backup.js` now checks both manifest hash
   and byte count before PostgreSQL restore.
2. **Project membership revocation** — `tests/api.project-sharing.test.js`
   verifies removed members lose task, page, attachment, and mutation access
   while a remaining member retains access.
3. **Migration failure atomicity** — `tests/db.migrator.test.js` injects a
   marker-write failure after migration SQL, verifies rollback of schema and
   marker, and verifies a retry applies the migration once.
4. **SSE delivery and lifecycle** — `tests/sse.unit.test.js` covers
   user-isolated delivery, source-client exclusion, disconnect cleanup, and
   shutdown; `tests/sse.api.test.js` covers authenticated delivery to a peer.
5. **Upgrade failure handling** — `tests/upgrade.unit.test.js` covers
   pre-backup failure/restart, rollback health-check failure, audit entries,
   and lock cleanup.

The new startup integration test executes 49 of 51 lines in `server/index.js`
(96.08%). `desktop/preload.js` remains at 0 of 11 lines because the smoke test
does not collect renderer-process coverage; treat it as an instrumentation
boundary until that process is instrumented. Interpret aggregate totals
alongside component and file-level reports, since strong server/browser
coverage can mask desktop and operator-script gaps.
