#!/bin/sh
# Starts the PostgreSQL test instance (Compose project mytodos-test-postgres)
# on port 3200, plus a host upgrade helper on port 3210.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TEST_ENV="$ROOT/test-env"
ENV_FILE="$TEST_ENV/postgres.env"
COMPOSE_FILE="$TEST_ENV/compose.postgres.yml"
PROJECT="mytodos-test-postgres"

if ! command -v podman >/dev/null 2>&1; then
  echo "podman is required for the PostgreSQL test instance" >&2
  exit 1
fi
if ! podman compose version >/dev/null 2>&1; then
  echo "podman compose provider missing. Install podman-compose or docker-compose." >&2
  exit 1
fi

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

mkdir -p "$TEST_ENV/run" "$TEST_ENV/logs" "$TEST_ENV/backups/postgres"
if [ ! -s "$ENV_FILE" ]; then
  (umask 077; cat > "$ENV_FILE" <<EOF
HOST_PORT=3200
POSTGRES_DB=mytodos_test
POSTGRES_USER=mytodos_test
POSTGRES_PASSWORD=$("$NODE_BIN" -e "process.stdout.write(require('crypto').randomBytes(24).toString('hex'))")
SESSION_SECRET=$("$NODE_BIN" -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))")
MYTODOS_UPDATE_REPO=roland171281/myTODOs
MYTODOS_UPGRADE_HELPER_TOKEN=$("$NODE_BIN" -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))")
EOF
  )
fi
set -a
. "$ENV_FILE"
set +a

if [ -z "${MYTODOS_UPDATE_TOKEN:-}" ] && command -v gh >/dev/null 2>&1; then
  MYTODOS_UPDATE_TOKEN="$(gh auth token 2>/dev/null || true)"
  export MYTODOS_UPDATE_TOKEN
fi

# Host helper for one-click updates of the test stack.
HELPER_OK=0
if command -v curl >/dev/null 2>&1; then
  if curl -fsS -H "Authorization: Bearer $MYTODOS_UPGRADE_HELPER_TOKEN" \
    http://127.0.0.1:3210/status >/dev/null 2>&1; then
    HELPER_OK=1
  fi
fi
if [ "$HELPER_OK" = "0" ]; then
  MYTODOS_HELPER_TOKEN="$MYTODOS_UPGRADE_HELPER_TOKEN" \
  MYTODOS_HELPER_HOST=0.0.0.0 \
  MYTODOS_HELPER_PORT=3210 \
  MYTODOS_HELPER_ALLOWED_CIDRS="10.0.0.0/8,172.16.0.0/12,192.168.0.0/16" \
  MYTODOS_BACKUP_DIR="$TEST_ENV/backups/postgres" \
  MYTODOS_HEALTH_URL="http://127.0.0.1:${HOST_PORT:-3200}/healthz" \
  MYTODOS_VERSION_URL="http://127.0.0.1:${HOST_PORT:-3200}/api/version" \
  MYTODOS_COMPOSE_CMD="podman compose" \
  MYTODOS_COMPOSE_FILE="$COMPOSE_FILE" \
  MYTODOS_COMPOSE_PROJECT="$PROJECT" \
  MYTODOS_COMPOSE_APP_SERVICE=app \
    setsid nohup "$NODE_BIN" "$ROOT/scripts/upgrade-helper.js" >>"$TEST_ENV/logs/postgres-helper.log" 2>&1 < /dev/null &
  echo $! > "$TEST_ENV/run/postgres-helper.pid"
  if command -v curl >/dev/null 2>&1; then
    i=0
    while [ "$i" -lt 50 ]; do
      if curl -fsS -H "Authorization: Bearer $MYTODOS_UPGRADE_HELPER_TOKEN" \
        http://127.0.0.1:3210/status >/dev/null 2>&1; then
        break
      fi
      i=$((i + 1))
      sleep 0.1
    done
    if [ "$i" -ge 50 ]; then
      echo "Upgrade helper failed to start; see $TEST_ENV/logs/postgres-helper.log" >&2
      exit 1
    fi
  fi
fi

podman compose -f "$COMPOSE_FILE" -p "$PROJECT" --env-file "$ENV_FILE" up -d --build
for i in $(seq 1 90); do
  if curl -fsS "http://127.0.0.1:${HOST_PORT:-3200}/healthz" >/dev/null 2>&1; then
    echo "PostgreSQL test: http://127.0.0.1:${HOST_PORT:-3200}"
    exit 0
  fi
  sleep 1
done
echo "PostgreSQL test failed to become healthy; see podman compose logs" >&2
exit 1
