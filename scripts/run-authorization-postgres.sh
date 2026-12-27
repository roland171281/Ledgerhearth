#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
if [[ -z "$NODE_BIN" || ! -x "$NODE_BIN" ]]; then
  echo "Node.js 22+ is required on PATH (or set NODE_BIN to its executable)." >&2
  exit 1
fi
NODE_VERSION="$("$NODE_BIN" --version)"
NODE_MAJOR="${NODE_VERSION#v}"
NODE_MAJOR="${NODE_MAJOR%%.*}"
if [[ ! "$NODE_MAJOR" =~ ^[0-9]+$ ]] || (( NODE_MAJOR < 22 )); then
  echo "Node.js 22+ is required; found $NODE_VERSION at $NODE_BIN." >&2
  exit 1
fi
cd "$ROOT_DIR"
"$NODE_BIN" --test-concurrency=1 --test tests/authorization-postgres.test.js tests/authorization-account-owner-postgres.test.js tests/authorization-setup-postgres.test.js
