#!/bin/sh
# Starts the local Ledgerhearth server on http://127.0.0.1:3000.
# Uses embedded PostgreSQL via @electric-sql/pglite in ./data/pg-dev when
# DATABASE_URL is unset (no Podman/Traefik required locally).
#
# The local upgrade helper is started automatically with a per-installation
# token. Set MYTODOS_HELPER_AUTOSTART=0 to disable it.
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

if [ -n "${NODE_BIN:-}" ] && [ -x "$NODE_BIN" ]; then
  :
elif command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
elif [ -x "$HOME/.local/share/pi-node/current/bin/node" ]; then
  NODE_BIN="$HOME/.local/share/pi-node/current/bin/node"
else
  echo "Node.js not found." >&2
  exit 1
fi

export HOST="${HOST:-127.0.0.1}"
export PORT="${PORT:-3000}"
export COOKIE_SECURE="${COOKIE_SECURE:-false}"
# Explicitly forward the optional test/PGlite data directory.
if [ -n "${PGLITE_DIR:-}" ]; then export PGLITE_DIR; fi
PID_FILE="${MYTODOS_PID_FILE:-/tmp/mytodos-server.pid}"
echo $$ > "$PID_FILE"

DATA_DIR="${MYTODOS_DATA_DIR:-$DIR/data}"
BACKUP_DIR="${MYTODOS_BACKUP_DIR:-$DIR/backups}"
TOKEN_FILE="${MYTODOS_HELPER_TOKEN_FILE:-$DATA_DIR/upgrade-helper.token}"
HELPER_PID_FILE="${MYTODOS_HELPER_PID_FILE:-$DATA_DIR/upgrade-helper.pid}"
HELPER_LOG="${MYTODOS_HELPER_LOG:-$BACKUP_DIR/upgrade-helper.log}"
HELPER_PORT="${MYTODOS_HELPER_PORT:-3010}"
HELPER_HOST="${MYTODOS_HELPER_HOST:-127.0.0.1}"

mkdir -p "$DATA_DIR" "$BACKUP_DIR"

# Keep sessions valid across local restarts/upgrades. Hosted deployments set
# SESSION_SECRET in the environment instead.
SESSION_SECRET_FILE="${MYTODOS_SESSION_SECRET_FILE:-$DATA_DIR/session-secret}"
if [ -z "${SESSION_SECRET:-}" ]; then
  if [ ! -s "$SESSION_SECRET_FILE" ]; then
    (umask 077; "$NODE_BIN" -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" > "$SESSION_SECRET_FILE")
  fi
  chmod 600 "$SESSION_SECRET_FILE" 2>/dev/null || true
  export SESSION_SECRET="$(cat "$SESSION_SECRET_FILE")"
fi

if [ ! -s "$TOKEN_FILE" ]; then
  (umask 077; "$NODE_BIN" -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" > "$TOKEN_FILE")
fi
chmod 600 "$TOKEN_FILE" 2>/dev/null || true
HELPER_TOKEN="$(cat "$TOKEN_FILE")"
export MYTODOS_HELPER_TOKEN="$HELPER_TOKEN"
export MYTODOS_UPGRADE_HELPER_TOKEN="$HELPER_TOKEN"
export MYTODOS_UPGRADE_HELPER_URL="${MYTODOS_UPGRADE_HELPER_URL:-http://127.0.0.1:$HELPER_PORT}"
export MYTODOS_BACKUP_DIR="$BACKUP_DIR"

# Local convenience: use the existing GitHub CLI login for private-repo
# update checks. Hosted deployments set MYTODOS_UPDATE_TOKEN explicitly.
if [ -z "${MYTODOS_UPDATE_TOKEN:-}" ] && command -v gh >/dev/null 2>&1; then
  GH_TOKEN_VALUE="$(gh auth token 2>/dev/null || true)"
  if [ -n "$GH_TOKEN_VALUE" ]; then
    export MYTODOS_UPDATE_TOKEN="$GH_TOKEN_VALUE"
  fi
fi

if [ "${MYTODOS_HELPER_AUTOSTART:-1}" != "0" ]; then
  HELPER_READY=0
  if command -v curl >/dev/null 2>&1; then
    if curl -fsS -H "Authorization: Bearer $HELPER_TOKEN" \
      "http://127.0.0.1:$HELPER_PORT/status" >/dev/null 2>&1; then
      HELPER_READY=1
    fi
  fi
  if [ "$HELPER_READY" = "0" ] && [ -f "$HELPER_PID_FILE" ] && kill -0 "$(cat "$HELPER_PID_FILE")" 2>/dev/null; then
    HELPER_READY=1
  fi
  if [ "$HELPER_READY" = "0" ]; then
    MYTODOS_HELPER_TOKEN="$HELPER_TOKEN" \
    MYTODOS_HELPER_HOST="$HELPER_HOST" \
    MYTODOS_HELPER_PORT="$HELPER_PORT" \
    MYTODOS_BACKUP_DIR="$BACKUP_DIR" \
      setsid nohup "$NODE_BIN" "$DIR/scripts/upgrade-helper.js" >>"$HELPER_LOG" 2>&1 < /dev/null &
    echo $! > "$HELPER_PID_FILE"
    if command -v curl >/dev/null 2>&1; then
      i=0
      while [ "$i" -lt 50 ]; do
        if curl -fsS -H "Authorization: Bearer $HELPER_TOKEN" \
          "http://127.0.0.1:$HELPER_PORT/status" >/dev/null 2>&1; then
          break
        fi
        i=$((i + 1))
        sleep 0.1
      done
    fi
  fi
fi

exec "$NODE_BIN" "$DIR/server/index.js"
