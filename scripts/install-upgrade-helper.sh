#!/bin/sh
# Installs the optional host upgrade helper as a systemd --user service.
#
# Local PGlite: start-server.sh already auto-starts the helper; this installer
# is mainly for an always-on host service and for Podman deployments.
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/mytodos"
ENV_FILE="$CONFIG_DIR/upgrade-helper.env"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT_FILE="$UNIT_DIR/mytodos-upgrade-helper.service"
DATA_DIR="${LEDGERHEARTH_DATA_DIR-${MYTODOS_DATA_DIR:-$DIR/data}}"
TOKEN_FILE="${LEDGERHEARTH_HELPER_TOKEN_FILE-${MYTODOS_HELPER_TOKEN_FILE:-$DATA_DIR/upgrade-helper.token}}"
[ -n "$DATA_DIR" ] || DATA_DIR="$DIR/data"
[ -n "$TOKEN_FILE" ] || TOKEN_FILE="$DATA_DIR/upgrade-helper.token"
MODE="local"

for arg in "$@"; do
  case "$arg" in
    --podman) MODE="podman" ;;
    --local) MODE="local" ;;
    -h|--help)
      echo "Usage: $0 [--local|--podman]"
      exit 0
      ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

if command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
elif [ -x "$HOME/.local/share/pi-node/current/bin/node" ]; then
  NODE_BIN="$HOME/.local/share/pi-node/current/bin/node"
else
  echo "Node.js not found." >&2
  exit 1
fi

mkdir -p "$CONFIG_DIR" "$UNIT_DIR" "$DATA_DIR" "$DIR/backups"
if [ ! -s "$TOKEN_FILE" ]; then
  (umask 077; "$NODE_BIN" -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" > "$TOKEN_FILE")
fi
chmod 600 "$TOKEN_FILE" 2>/dev/null || true
TOKEN="$(cat "$TOKEN_FILE")"

if [ "$MODE" = "podman" ]; then
  HELPER_HOST="0.0.0.0"
  ALLOWED_CIDRS="10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
  APP_URL="http://host.containers.internal:3010"
else
  HELPER_HOST="127.0.0.1"
  ALLOWED_CIDRS=""
  APP_URL="http://127.0.0.1:3010"
fi

(umask 077; cat > "$ENV_FILE" <<EOF
LEDGERHEARTH_HELPER_TOKEN=$TOKEN
LEDGERHEARTH_HELPER_HOST=$HELPER_HOST
LEDGERHEARTH_HELPER_PORT=3010
LEDGERHEARTH_HELPER_ALLOWED_CIDRS=$ALLOWED_CIDRS
LEDGERHEARTH_BACKUP_DIR=$DIR/backups
EOF
)
chmod 600 "$ENV_FILE"

cat > "$UNIT_FILE" <<EOF
[Unit]
Description=Ledgerhearth host upgrade helper
After=network.target

[Service]
Type=simple
WorkingDirectory=$DIR
EnvironmentFile=$ENV_FILE
ExecStart=$NODE_BIN $DIR/scripts/upgrade-helper.js
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
EOF

if command -v systemctl >/dev/null 2>&1; then
  systemctl --user daemon-reload
  systemctl --user enable --now mytodos-upgrade-helper.service
fi

echo "Upgrade helper installed for mode: $MODE"
echo "Systemd unit: $UNIT_FILE"
echo "Env file:     $ENV_FILE"
echo
echo "App configuration:"
echo "  LEDGERHEARTH_UPGRADE_HELPER_URL=$APP_URL"
echo "  LEDGERHEARTH_UPGRADE_HELPER_TOKEN=$TOKEN"
if [ "$MODE" = "podman" ]; then
  echo
  echo "Add both lines to .env, then recreate the app container."
  echo "The helper is reachable from the Podman network; restrict port 3010"
  echo "with the host firewall and keep LEDGERHEARTH_HELPER_ALLOWED_CIDRS narrow."
fi
