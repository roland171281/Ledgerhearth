# Troubleshooting

Start with the healthcheck:

```sh
curl -s http://127.0.0.1:3000/healthz
# {"ok":true,"db":"pg"} or {"ok":true,"db":"pglite"}
```

If this fails, the server or database is not running.

## Login and sessions

| Symptom | Likely cause | Fix |
|---|---|---|
| Login appears to succeed but the browser returns to the login screen | `Secure` cookie over plain HTTP, or wrong proxy trust | Set `TRUST_PROXY=false` for direct HTTP; use HTTPS behind a proxy |
| Works in the browser, fails in Electron | Desktop URL uses `http` while the cookie is `Secure`, or the server URL is wrong | Use the same scheme as the server; check **Account → Change server URL** |
| `429 RATE_LIMITED` after a few attempts | Login rate limit | Wait for the window to expire; check `TRUST_PROXY` if clients share a proxy |
| First setup is blocked with `403 SETUP_ALREADY_DONE` | A user already exists | Log in or create a user via CLI |
| Password reset needed | Use the admin user management or the break-glass CLI | Admin: Account → Administration → reset password. CLI: `node scripts/create-user.js --promote <username>` / create a rescue admin |

### Cookies and proxy trust

- Direct HTTP: `TRUST_PROXY=false`, `COOKIE_SECURE=false`.
- Behind Traefik: `TRUST_PROXY=true`, `COOKIE_SECURE=auto` (or `true`).
- Do **not** enable `TRUST_PROXY` on a directly exposed app.

See [security.md](security.md#proxy-trust).

## Live updates / SSE

| Symptom | Likely cause | Fix |
|---|---|---|
| Changes appear only after reload | SSE blocked or buffered | Check `/api/events` in the browser network tab |
| SSE connects but events are delayed | Traefik buffering | Set `responseForwarding.flushInterval: -1` |
| SSE returns 401 | Not authenticated | Log in; cookies must be sent (same origin) |
| No event for your own change | Expected: same `X-Client-Id` is excluded | Use another tab/client to verify |

## Database

| Symptom | Likely cause | Fix |
|---|---|---|
| `{"ok":true,"db":"pglite"}` locally | `DATABASE_URL` is unset | Expected for local development |
| `db` connection errors in Compose | Wrong `POSTGRES_*`/`DATABASE_URL` or DB not healthy | Check `podman compose ps` and `logs db` |
| Migrations fail at startup | Schema drift or a non-idempotent migration | Check logs; restore a backup; inspect `schema_migrations` |
| PGlite state is corrupt | Interrupted local process | Back up `data/`, then remove `data/pg-dev` only if you accept data loss |

Production uses the `pgdata` volume. `podman compose down -v` deletes it.

## Ports and networking

| Symptom | Fix |
|---|---|
| `EADDRINUSE` | Another process uses 3000; set `PORT`/`HOST_PORT` |
| Site not reachable from another machine | App binds to `127.0.0.1`; use Traefik or explicitly change the bind address |
| Traefik gets 502 | App not running or wrong upstream URL; check `127.0.0.1:3000/healthz` |

## Tests

| Symptom | Fix |
|---|---|
| `Chrome/Chromium for E2E not found` | Set `CHROME_BIN=/path/to/chrome` |
| `playwright-core missing` | Run `npm ci` |
| Test run hangs | Run suites separately; use `./scripts/run-tests.sh all --verbose` |
| Electron smoke test fails on Linux | Run under `xvfb-run`; keep `--no-sandbox` |
| Failure output is hidden | Add `--verbose` |

The runner uses Electron as the Node runtime. A system `node` is not required.

## Electron desktop

| Symptom | Fix |
|---|---|
| Blank window | Check `desktop/` and `public/` are present; inspect the developer console |
| Connect dialog loops | URL must be reachable and use `http://` or `https://` |
| `ERR_FAILED` headless | Use `xvfb-run` and `--no-sandbox` |
| Screenshot button does nothing | Install a supported screenshot tool or set `LEDGERHEARTH_SCREENSHOT_CMD` (`MYTODOS_SCREENSHOT_CMD` remains supported) |
| Window off-screen | Delete `userData/window.json` |

## MCP

| Symptom | Fix |
|---|---|
| `LEDGERHEARTH_API_TOKEN ist nicht gesetzt` | Set `LEDGERHEARTH_API_TOKEN` in `mcp.json` (`MYTODOS_API_TOKEN` remains supported) |
| 401 | Token revoked/wrong; create a new one |
| Connection refused | Check `LEDGERHEARTH_API_URL` and server health |
| Changes do not show live | Check SSE/Traefik buffering |
| History actor is not `(mcp)` | Use a bearer token, not a session cookie |

## Attachments

| Symptom | Fix |
|---|---|
| Upload rejected | Only image MIME types, max ~10 MB image / 15 MB JSON |
| Image missing after migration | Check the legacy attachments directory and migration logs |
| 404 on `/api/attachments/:id` | Wrong user or deleted attachment |

## i18n and UI

| Symptom | Fix |
|---|---|
| Raw key shown | Add the key to `public/locales/en.js`; German is the source |
| Language does not stick | Check the account preferences and `PATCH /api/auth/preferences` |
| Layout broken after CSS change | Check `public/styles/main.css` import order and `@layer` rules |

## Getting more information

```sh
podman compose logs -f app
podman compose logs -f db
./scripts/run-tests.sh all --verbose
```

For architecture and module locations, see [architecture.md](architecture.md).
