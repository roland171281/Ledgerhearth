#!/bin/sh
# Convenience wrapper for the host-side upgrade orchestrator.
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"

if command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
elif [ -x "$HOME/.local/share/pi-node/current/bin/node" ]; then
  NODE_BIN="$HOME/.local/share/pi-node/current/bin/node"
else
  echo "Node.js not found." >&2
  exit 1
fi

exec "$NODE_BIN" "$DIR/upgrade.js" "$@"
