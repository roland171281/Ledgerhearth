#!/bin/sh
# Shows health/version of both test instances.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TEST_ENV="$ROOT/test-env"
for item in "PGlite:3100" "PostgreSQL:3200"; do
  name="${item%%:*}"
  port="${item##*:}"
  echo "--- $name"
  curl -fsS "http://127.0.0.1:$port/healthz" 2>/dev/null || echo "down"
  echo
  curl -fsS "http://127.0.0.1:$port/api/version" 2>/dev/null || echo "no version"
  echo
done
