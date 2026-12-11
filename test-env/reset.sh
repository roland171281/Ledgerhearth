#!/bin/sh
# Deletes ONLY test data/backups and the test PostgreSQL volume.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TEST_ENV="$ROOT/test-env"

printf 'Delete all test data, backups and the PostgreSQL test volume? [y/N] '
read -r answer
case "$answer" in
  y|Y|yes|YES) ;;
  *) echo "Cancelled."; exit 0 ;;
esac

"$TEST_ENV/stop.sh" || true
if command -v podman >/dev/null 2>&1; then
  # No env file is needed for down -v; use the explicit test project/file.
  podman compose -f "$TEST_ENV/compose.postgres.yml" -p mytodos-test-postgres down -v 2>/dev/null || true
fi
rm -rf "$TEST_ENV/data" "$TEST_ENV/run" "$TEST_ENV/backups" "$TEST_ENV/logs" "$TEST_ENV/postgres.env"
echo "Test environment reset."
