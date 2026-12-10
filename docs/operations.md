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
git clone https://github.com/roland171281/myTODOs.git
cd myTODOs
git checkout roland171281/Hosting
```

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
| `MYTODOS_COMMIT` | git HEAD | Server | Build commit shown in `/api/version` |
| `MYTODOS_BUILD_TIME` | unset | Server | Build timestamp shown in `/api/version` |
| `MYTODOS_URL` | unset | Electron | Initial server URL |
| `MYTODOS_API_URL` | `http://127.0.0.1:3000` | MCP | REST base URL |
| `MYTODOS_API_TOKEN` | unset | MCP | Bearer token |
| `MYTODOS_SCREENSHOT_CMD` | unset | Electron | Custom screenshot command |
| `CHROME_BIN` | `/usr/bin/google-chrome-stable` | Tests | Chrome for Playwright |
| `ELECTRON_BIN` | `node_modules/electron/dist/electron` | Tests | Node runtime |

The authoritative template is [`.env.example`](../.env.example).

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

```sh
git pull origin roland171281/Hosting
podman compose up -d --build
```

Migrations run automatically at app startup (`initSchema`). The PostgreSQL
volume is preserved. Admins can check the installed version, commit, schema and
database mode under **Settings → System**; `GET /api/version` exposes the same
non-secret metadata publicly.

The migrator writes `app_meta.schema_version`; the normal server entry point
also records `app_meta.app_version` and optional build metadata. The app refuses
to start when the database schema is newer than the app. Upgrades are
forward-only; take and verify a backup before updating.

## Backup and restore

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
