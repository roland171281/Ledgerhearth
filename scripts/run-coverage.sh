#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
C8_ENTRY="$ROOT_DIR/node_modules/c8/bin/c8.js"
cd "$ROOT_DIR"
if [[ -z "$NODE_BIN" || ! -x "$NODE_BIN" ]]; then
  echo "Node.js 22+ is required on PATH (or set NODE_BIN to its executable)." >&2
  exit 1
fi
NODE_VERSION="$("$NODE_BIN" --version)"
NODE_MAJOR="${NODE_VERSION#v}"
NODE_MAJOR="${NODE_MAJOR%%.*}"
if [[ ! "$NODE_MAJOR" =~ ^[0-9]+$ ]] || (( NODE_MAJOR < 22 )); then
  echo "Node.js 22+ is required; found $NODE_VERSION at $NODE_BIN." >&2
  exit 1
fi
if [[ ! -f "$C8_ENTRY" ]]; then
  echo "C8 entry point not found: $C8_ENTRY" >&2
  exit 1
fi

# Prevent report artifacts from a prior run from masking missing new output.
rm -rf "$ROOT_DIR/coverage"

# Collect coverage from every test suite and desktop smoke in the same V8 run.
"$NODE_BIN" "$C8_ENTRY" sh -c '
  ./scripts/run-tests.sh all && env -u ELECTRON_RUN_AS_NODE npm run test:desktop && npm run test:authorization-postgres
'

"$NODE_BIN" scripts/check-coverage.js

"$NODE_BIN" "$C8_ENTRY" --config .c8-authorization.json --temp-directory coverage/tmp --clean=false \
  --reporter=text --reporter=html --reporter=lcov \
  --check-coverage --per-file --lines 100 --functions 100 --branches 100 --statements 100 \
  report

for report_file in coverage/authorization/index.html coverage/authorization/lcov.info; do
  if [[ ! -s "$report_file" ]]; then
    echo "Focused authorization coverage report was not created: $report_file" >&2
    exit 1
  fi
done
