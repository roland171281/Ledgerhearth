#!/bin/sh
# Starts myTODOs directly via the Electron binary (no npm/Node in PATH needed)
DIR="$(cd "$(dirname "$0")" && pwd)"
ELECTRON="$DIR/node_modules/electron/dist/electron"

if [ ! -x "$ELECTRON" ]; then
  echo "Electron nicht gefunden – einmalig installieren:"
  echo "  ~/.local/share/pi-node/current/bin/npm install"
  exit 1
fi

exec "$ELECTRON" "$DIR" ${SANDBOX:+} ${ELECTRON_ARGS:---no-sandbox}
