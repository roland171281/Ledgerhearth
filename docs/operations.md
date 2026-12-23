# Operations

Production setup: Podman + PostgreSQL + Traefik. The Compose setup publishes the
app on `127.0.0.1` (the container itself listens on `0.0.0.0`); Traefik terminates
TLS and forwards traffic. For local development, see
[getting-started.md](getting-started.md).

## Prerequisites

- Linux host with Podman and `podman compose` (or `podman-compose`)
- Traefik for HTTPS (recommended)
- Git
- Optional outside containers: Node.js 22+ for CLI scripts, Electron, or MCP

```sh
git clone https://github.com/roland171281/myTODOs.git Ledgerhearth
cd Ledgerhearth
git checkout roland171281/Hosting
```

The current public repository still uses the historical `myTODOs` URL. The
clone destination uses the current product name; the remote URL will change
after the repository destination is decided.

## Configuration

```sh
cp .env.example .env
```

At minimum set `POSTGRES_PASSWORD` and `SESSION_SECRET`:

```sh
openssl rand -hex 32
```

### Environment variables

| Variable | Default | Scope | Meaning |
|---|---|---|---|
| `HOST_PORT` | `3000` | Compose | Host port bound to `127.0.0.1` |
| `HOST` | `127.0.0.1` local, `0.0.0.0` image | Server | Listen address |
| `PORT` | `3000` | Server | Listen port |
| `DATABASE_URL` | unset | Server | PostgreSQL URL; unset uses PGlite |
| `POSTGRES_DB` | `mytodos` | Compose | Database name |
| `POSTGRES_USER` | `mytodos` | Compose | Database user |
| `POSTGRES_PASSWORD` | required | Compose | Database password |
| `SESSION_SECRET` | required in production | Server | HMAC key for session cookies |
| `COOKIE_SECURE` | `auto` | Server | `auto`, `true`, or `false` |
| `TRUST_PROXY` | `false` in code, `true` in Compose | Server | Trust `X-Forwarded-*` |
| `BOOTSTRAP_USER` | unset | Server | Create this user on startup |
| `BOOTSTRAP_PASSWORD` | unset | Server | Password for bootstrap user |
| `BOOTSTRAP_DISPLAY_NAME` | username | Server | Display name for bootstrap user |
| `LEDGERHEARTH_COMMIT` (`MYTODOS_COMMIT`) | git HEAD | Server | Build commit shown in `/api/version` |
| `LEDGERHEARTH_BUILD_TIME` (`MYTODOS_BUILD_TIME`) | unset | Server | Build timestamp shown in `/api/version` |
| `LEDGERHEARTH_UPDATE_CHECK` (`MYTODOS_UPDATE_CHECK`) | `auto` | Server | `off` disables outbound GitHub update checks |
| `LEDGERHEARTH_UPDATE_REPO` (`MYTODOS_UPDATE_REPO`) | `roland171281/myTODOs` | Server | GitHub repo used by the admin update check |
| `LEDGERHEARTH_UPDATE_TOKEN` (`MYTODOS_UPDATE_TOKEN`) | unset | Server | Read-only GitHub token for private repositories |
| `LEDGERHEARTH_UPGRADE_HELPER_URL` (`MYTODOS_UPGRADE_HELPER_URL`) | unset | Server | Loopback URL of the optional upgrade helper |
| `LEDGERHEARTH_UPGRADE_HELPER_TOKEN` (`MYTODOS_UPGRADE_HELPER_TOKEN`) | unset | Server | Bearer token shared with the upgrade helper |
| `LEDGERHEARTH_HELPER_TOKEN` (`MYTODOS_HELPER_TOKEN`) | required | Helper | Bearer token for the host upgrade helper |
| `LEDGERHEARTH_HELPER_HOST` (`MYTODOS_HELPER_HOST`) | `127.0.0.1` | Helper | Listen address; keep loopback |
| `LEDGERHEARTH_HELPER_PORT` (`MYTODOS_HELPER_PORT`) | `3010` | Helper | Helper port |
| `LEDGERHEARTH_HELPER_ALLOWED_CIDRS` (`MYTODOS_HELPER_ALLOWED_CIDRS`) | unset | Helper | Private CIDRs allowed when the helper is not loopback-only |
| `LEDGERHEARTH_URL` (`MYTODOS_URL`) | unset | Electron | Initial server URL |
| `LEDGERHEARTH_API_URL` (`MYTODOS_API_URL`) | `http://127.0.0.1:3000` | MCP | REST base URL |
| `LEDGERHEARTH_API_TOKEN` (`MYTODOS_API_TOKEN`) | unset | MCP | Bearer token |
| `LEDGERHEARTH_SCREENSHOT_CMD` (`MYTODOS_SCREENSHOT_CMD`) | unset | Electron | Custom screenshot command |
| `CHROME_BIN` | `/usr/bin/google-chrome-stable` | Tests | Chrome for Playwright |
| `ELECTRON_BIN` | `node_modules/electron/dist/electron` | Tests | Node runtime |

The authoritative template is [`.env.example`](../.env.example).
All `LEDGERHEARTH_*` settings have a corresponding `MYTODOS_*` compatibility
name with the same suffix. The Ledgerhearth name takes precedence when both
are present, even when its value is empty; an unset value falls back to the
legacy name, then to the documented default. This lets deployments migrate
one setting at a time.

`start-server.sh` also accepts `LEDGERHEARTH_SESSION_SECRET_FILE`,
`LEDGERHEARTH_HELPER_TOKEN_FILE`, `LEDGERHEARTH_HELPER_PID_FILE`,
`LEDGERHEARTH_HELPER_LOG`, and `LEDGERHEARTH_HELPER_AUTOSTART`, each with the
matching `MYTODOS_*` fallback. These control local secret/token storage and
the helper process; their defaults and existing filenames are unchanged.

## `TRUST_PROXY` and `COOKIE_SECURE`

`TRUST_PROXY=true` means the server believes `X-Forwarded-For` and
`X-Forwarded-Proto`. Only enable it when a trusted reverse proxy is in front and
the app is not directly reachable.

| Deployment | `TRUST_PROXY` | `COOKIE_SECURE` |
|---|---|---|
| Directly exposed, no proxy | `false` | `false` for HTTP, `true` only with TLS |
| Behind Traefik, app internal only | `true` | `auto` or `true` |
| Local development | `false` | `false` |

Wrong combination: `TRUST_PROXY=true` on a directly reachable app allows clients
to spoof `X-Forwarded-For` and evade the login rate limit. See
[security.md](security.md#proxy-trust).

## Start the stack

```sh
podman compose up -d --build
```

Check status and health:

```sh
podman compose ps
curl -s http://127.0.0.1:3000/healthz
# {"ok":true,"db":"pg"}
```

Logs:

```sh
podman compose logs -f app
podman compose logs -f db
```

The app container is published only on `127.0.0.1:${HOST_PORT}:3000`. External
access goes through Traefik.

## Traefik

Use [deploy/traefik-dynamic.example.yml](../deploy/traefik-dynamic.example.yml)
as a file-provider template and adjust the host rule:

```yaml
http:
  routers:
    mytodos:
      rule: "Host(`todos.example.org`)"
      entryPoints: [websecure]
      tls:
        certResolver: letsencrypt
      service: mytodos

  services:
    mytodos:
      loadBalancer:
        passHostHeader: true
        responseForwarding:
          flushInterval: -1   # required for SSE (/api/events)
        servers:
          - url: "http://127.0.0.1:3000"
```

`flushInterval: -1` prevents buffering of server-sent events.

## First user

Choose one:

1. **Browser setup**: open the site; if no user exists, the setup screen appears.
2. **Bootstrap env**: set `BOOTSTRAP_USER`, `BOOTSTRAP_PASSWORD`, and optionally
   `BOOTSTRAP_DISPLAY_NAME`, then restart the app container. The bootstrap user
   is created as an admin.
3. **CLI**:

```sh
podman compose exec app node scripts/create-user.js roland "<password>" "Roland"
podman compose exec app node scripts/create-user.js roland "<password>" "Roland" --token
```

The first user created via CLI automatically becomes an admin. Use `--admin`
explicitly when creating another admin. The `--token` form prints an MCP/API
token once.

Break-glass / recovery:

```sh
# Promote an existing local user to admin (e.g. after a lockout)
podman compose exec app node scripts/create-user.js --promote roland

# Create a fresh local admin
podman compose exec app node scripts/create-user.js rescue "<password>" "Rescue" --admin
```

## Updates

Admins can check the installed version, commit, schema and database mode under
**Settings → System**; `GET /api/version` exposes the same non-secret metadata
publicly.

### Host upgrade script

The recommended path is the host-side orchestrator. It never runs from the web
process and refuses to upgrade without an explicit `--yes`.

```sh
# Read-only status: version, health, available backups
node scripts/upgrade.js check --mode podman

# Backup only (PGlite stops the app while copying; PostgreSQL uses pg_dump)
node scripts/upgrade.js backup --mode podman

# Export the verified backup to a file
node scripts/upgrade.js backup --mode podman --output /srv/backups/mytodos.sql.gz
node scripts/upgrade.js backup --mode local --output /srv/backups/mytodos.tar.gz

# Upgrade to a tag/commit; creates a verified backup first
node scripts/upgrade.js apply --mode podman --to v0.3.0 --yes

# Roll back to the backup + previous commit
node scripts/upgrade.js rollback --mode podman \
  --backup backups/mytodos-YYYYMMDD-HHMMSS-v1.2.0/manifest.json --yes
```

For a local PGlite server, use `--mode local` (the default). Add `--install` if
`package-lock.json` changed and `npm ci` must run after checkout. `--dry-run`
prints the plan without changing anything. The script takes a lock in
`backups/.upgrade.lock`, writes `backups/upgrade-audit.jsonl`, and aborts on a
dirty worktree.

Environment overrides: `LEDGERHEARTH_ROOT`, `LEDGERHEARTH_BACKUP_DIR`,
`LEDGERHEARTH_DATA_DIR`, `LEDGERHEARTH_PID_FILE`, `LEDGERHEARTH_HEALTH_URL`,
`LEDGERHEARTH_VERSION_URL`, `LEDGERHEARTH_START_CMD`, `LEDGERHEARTH_STOP_CMD`,
`LEDGERHEARTH_COMPOSE_CMD`, `LEDGERHEARTH_COMPOSE_PROJECT`,
`LEDGERHEARTH_COMPOSE_FILE`, `LEDGERHEARTH_COMPOSE_APP_SERVICE`,
`LEDGERHEARTH_SERVER_LOG`, `LEDGERHEARTH_UPGRADE_TIMEOUT_MS`, and
`LEDGERHEARTH_UPGRADE_MODE` (each accepts its `MYTODOS_*` legacy alias).
If the admin System tab should show backups, the web process needs the same
`LEDGERHEARTH_BACKUP_DIR` as the upgrade script.

### Maintenance page

`public/maintenance.html` is a self-contained page with German and English text
and no external assets. The app cannot serve it while it is stopped, so the
reverse proxy must serve it during the update window.

Nginx example:

```nginx
error_page 502 503 504 /maintenance.html;
location = /maintenance.html {
    root /srv/mytodos/public;
    internal;
}
```

For Traefik, route 502–504 responses through an `errors` middleware to a tiny
static maintenance service (for example an `nginx:alpine` container mounting
`public/maintenance.html`). Keep the page out of search indexes; it already
sends `noindex`.

### Optional one-click upgrade helper

The System tab can show a real **Upgrade** button only when a separate host-side
helper is configured. The web process still never runs a shell command; it
calls a fixed loopback API.

Install it as a `systemd --user` service with the same user that owns the
checkout and rootless Podman:

```sh
# Local/native app (also started automatically by start-server.sh)
./scripts/install-upgrade-helper.sh --local

# Hosted Podman app (helper listens on the host; app reaches it via host gateway)
./scripts/install-upgrade-helper.sh --podman
```

The installer creates a token in `data/upgrade-helper.token` (mode 600), writes
`~/.config/mytodos/upgrade-helper.env`, installs the user unit and starts it.

For Podman, add the printed lines to `.env`:

```env
LEDGERHEARTH_UPGRADE_HELPER_URL=http://host.containers.internal:3010
LEDGERHEARTH_UPGRADE_HELPER_TOKEN=<printed-token>
```

For local/native, `start-server.sh` already generates the token and starts the
helper; the systemd unit is optional for an always-on helper. If both exist,
`start-server.sh` detects the running helper and does not start a second one.

The helper requires the bearer token, accepts only a validated release tag
(`v1.2.3`) plus a fixed mode, and runs one job at a time. The admin endpoint
additionally requires the current password, the `X-MyTODOS-Confirm: upgrade`
header, same-origin, and is rate-limited. It writes
`backups/upgrade-helper-audit.jsonl`.

For Podman, the helper binds to the host and allows the private container
networks listed in `LEDGERHEARTH_HELPER_ALLOWED_CIDRS`. Keep port 3010 firewalled
from public networks. Do not expose the helper on a public interface.

### Manual fallback

```sh
git pull origin roland171281/Hosting
podman compose up -d --build
```

Migrations run automatically at app startup (`initSchema`). The PostgreSQL
volume is preserved. The migrator writes `app_meta.schema_version`; the normal
server entry point also records `app_meta.app_version` and optional build
metadata. The app refuses to start when the database schema is newer than the
app. Upgrades are forward-only; take and verify a backup before updating.

For Podman, a rollback stops the app, recreates the database from the dump
(`dropdb --force` + `createdb`, `psql -v ON_ERROR_STOP=1`), checks out the
previous commit and starts the stack again. This is deliberate: restoring a dump
into an already-migrated database would fail or leave a mixed state.

Test a rollback in staging before relying on it. A rollback restores the database
and the previous release together; sessions are part of the database and roll
back with it. The script also verifies the health/version endpoint, the schema
version and (when available) the running commit after an upgrade.

## Backup and restore

The default backup directory is `backups/` next to the checkout. Admins can
change it under **Settings → System → Backup**; the value is stored in
`app_meta.backup_dir`. The host helper receives the configured directory when it
creates a manual backup. The directory must be absolute and writable by the
helper user.

The helper token is privileged: the `/backup` helper endpoint accepts an
absolute, non-root target directory. Treat the token like a host-admin secret.
The admin UI path only passes the directory stored in `app_meta.backup_dir`.

`--output` writes an additional export file:

- PGlite: `.tar.gz`
- PostgreSQL: `.sql` or `.sql.gz`

Existing manual commands:

Backup:

```sh
mkdir -p backups
podman compose exec db pg_dump -U mytodos mytodos \
  > "backups/mytodos-$(date +%F-%H%M).sql"
```

Restore into an empty/compatible database:

```sh
cat backups/mytodos-YYYY-MM-DD-HHMM.sql \
  | podman compose exec -T db psql -U mytodos -d mytodos
```

Test restores regularly. Do not restore over a live database without a backup.

## Useful commands

```sh
podman compose ps
podman compose logs -f app
podman compose restart app
podman compose down          # stops, keeps pgdata volume
podman compose down -v       # WARNING: deletes the database volume
```

## Production checklist

- [ ] `POSTGRES_PASSWORD` and `SESSION_SECRET` are strong and unique
- [ ] `TRUST_PROXY` matches the topology (true only behind Traefik)
- [ ] App port is not exposed directly
- [ ] Traefik uses HTTPS and `flushInterval: -1`
- [ ] Backups run regularly and restores are tested
- [ ] First user created; bootstrap credentials removed from `.env` afterwards
- [ ] Monitoring hits `/healthz`
- [ ] Logs are collected and reviewed
- [ ] Updates are deployed with a backup taken first

## Related

- [Security](security.md)
- [Troubleshooting](troubleshooting.md)
- [Migration from legacy JSON](migration-json.md)
- [MCP](mcp.md)
