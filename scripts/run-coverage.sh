#!/usr/bin/env bash
set +e

# Collect coverage from every test suite and desktop smoke in the same V8 run.
c8 sh -c '
./scripts/run-tests.sh all
suite_status=$?
npm run test:desktop
desktop_status=$?
if [ "$suite_status" -ne 0 ]; then exit "$suite_status"; fi
exit "$desktop_status"
'
run_status=$?

node scripts/check-coverage.js
coverage_status=$?

if [[ "$run_status" -ne 0 ]]; then exit "$run_status"; fi
exit "$coverage_status"
