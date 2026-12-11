#!/bin/sh
# Stops both test instances. Keeps their data and backups.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TEST_ENV="$ROOT/test-env"

if [ -f "$TEST_ENV/run/pglite.pid" ]; then
  pid="$(cat "$TEST_ENV/run/pglite.pid")"
  if kill -0 "$pid" 2>/dev/null; then kill "$pid" 2>/dev/null || true; fi
fi
if [ -f "$TEST_ENV/run/pglite-helper.pid" ]; then
  pid="$(cat "$TEST_ENV/run/pglite-helper.pid")"
  if kill -0 "$pid" 2>/dev/null; then kill "$pid" 2>/dev/null || true; fi
fi

if [ -f "$TEST_ENV/postgres.env" ]; then
  set -a; . "$TEST_ENV/postgres.env"; set +a
  if [ -f "$TEST_ENV/run/postgres-helper.pid" ]; then
    pid="$(cat "$TEST_ENV/run/postgres-helper.pid")"
    if kill -0 "$pid" 2>/dev/null; then kill "$pid" 2>/dev/null || true; fi
  fi
  if command -v podman >/dev/null 2>&1; then
    podman compose -f "$TEST_ENV/compose.postgres.yml" -p mytodos-test-postgres down 2>/dev/null || true
  fi
fi
echo "Test instances stopped (data preserved)."
