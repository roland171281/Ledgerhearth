#!/bin/sh
# Starts the PGlite test instance from the main checkout on port 3100.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TEST_ENV="$ROOT/test-env"
export TEST_ENV
set -a
. "$TEST_ENV/pglite.env"
set +a

mkdir -p "$MYTODOS_DATA_DIR" "$MYTODOS_BACKUP_DIR" "$TEST_ENV/logs" "$TEST_ENV/run/pglite"

if [ -f "$MYTODOS_PID_FILE" ] && kill -0 "$(cat "$MYTODOS_PID_FILE")" 2>/dev/null; then
  echo "PGlite test already running (PID $(cat "$MYTODOS_PID_FILE"))"
  exit 0
fi

setsid nohup "$ROOT/start-server.sh" > "$TEST_ENV/logs/pglite-server.log" 2>&1 < /dev/null &
for i in $(seq 1 50); do
  if curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then
    echo "PGlite test: http://127.0.0.1:$PORT"
    exit 0
  fi
  sleep 0.5
done
echo "PGlite test failed to start; see $TEST_ENV/logs/pglite-server.log" >&2
exit 1
