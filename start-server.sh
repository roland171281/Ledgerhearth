#!/bin/sh
# Starts the local myTODOs test server on http://127.0.0.1:3000.
# Uses embedded PostgreSQL via @electric-sql/pglite in ./data/pg-dev when
# DATABASE_URL is unset (no Podman/Traefik required locally).
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

if command -v node >/dev/null 2>&1; then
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

exec "$NODE_BIN" "$DIR/server/index.js"
