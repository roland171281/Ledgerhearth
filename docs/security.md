# Security

This document describes the security model and the operational settings that
must match the deployment topology. It is not a substitute for a full review.

## Assets and trust boundaries

- Personal tasks, diary entries, tags, time logs, and their history are scoped
  to their user. Project data can be shared with project members and is
  authorized by project membership and role. An attachment remains accessible
  to its uploader; project members can also access attachments within projects
  they can read. Removing a member does not revoke access for that member when
  they are the uploader.
- The browser/Electron session is authenticated by an `HttpOnly` session cookie.
- MCP and scripts authenticate with a bearer API token.
- PostgreSQL is reachable only by the app container in the Compose setup.
- Traefik is the only public entry point in the documented production setup.

The app assumes that a trusted reverse proxy terminates TLS and forwards only
requests it has validated. That assumption is controlled by `TRUST_PROXY`.

## Authentication

### Passwords

- Hashed with `crypto.scrypt` and a random salt.
- Minimum length: 4 characters (application policy; choose a stronger password
  operationally).
- Verification uses `crypto.timingSafeEqual`.
- Raw passwords are never stored or logged.

### Sessions

- Signed HMAC values containing `{ uid, exp, sv }` (`sv` = session version).
- Cookie attributes: `Path=/`, `HttpOnly`, `SameSite=Lax`, `Max-Age`.
- `Secure` is added when `COOKIE_SECURE=true`, when the socket is TLS, or when
  `COOKIE_SECURE=auto` and a trusted proxy reports `X-Forwarded-Proto: https`.
- Logout sends an expired cookie.
- Password changes, password resets, deactivation, and "sign out all sessions"
  increment `users.session_version`, invalidating older cookies.
- Legacy cookies without `sv` are treated as version 0; after the first
  revocation they stop working.

### Roles and user administration

- `admin` manages user accounts. `member` cannot administer users and can
  access personal data plus shared project data allowed by their project role.
- Admin routes are **cookie-only**; API/MCP bearer tokens cannot manage users.
- The first setup/bootstrap user is an admin. The oldest active user becomes
  admin when an existing installation is migrated.
- The last active admin cannot be demoted, deactivated, or deleted.
- Admins cannot deactivate, delete, or demote themselves.
- Admin-created users and password resets set `must_change_password=true`;
  protected API routes return `403 PASSWORD_CHANGE_REQUIRED` until it is changed.
- Deactivation blocks sessions and API tokens immediately.
- Deletion is a soft delete: the account is anonymized and disabled, but task
  data and history remain owned by the original user ID.
- Administrative actions are written to `audit_log`.

### API tokens

- Raw token format: `mtd_...`.
- Only the SHA-256 hash is stored.
- The raw token is shown once in the account modal/CLI.
- Tokens are scoped to one user and can be revoked.
- Bearer auth is intended for MCP/scripts; the web UI uses session cookies.
- Password resets and admin "revoke tokens" delete the user's tokens immediately.

### Remote MCP

`POST /mcp` is a Streamable HTTP MCP endpoint mounted in the app server.

- **Bearer tokens only**; session cookies are rejected.
- The token resolves to one user; every tool call is scoped to that user.
- Requests are rate-limited per user (default 120/minute).
- Tool calls are logged as `[mcp] <user>: <tool>`; raw tokens are never logged.
- The endpoint must be behind TLS (Traefik or equivalent).
- `GET`/`DELETE /mcp` return `405`; the current transport is stateless POST.
- Tokens are never accepted in URLs or query strings.
- No direct database access: tools use the same REST API/store boundary as the UI.

For third-party or cloud clients, add OAuth 2.1/discovery separately; the
current bearer-token model is intended for trusted, self-hosted clients.

## Rate limiting

Setup and login are protected by an in-memory sliding-window limiter:

- default: 10 attempts per 60 seconds per client key
- configurable via `createApp({ loginRateLimit })` (tests use a smaller limit)
- applies to both successful and failed attempts
- state is per process; multiple instances do not share buckets

## Proxy trust

`TRUST_PROXY` controls whether `X-Forwarded-For` and `X-Forwarded-Proto` are
believed.

- **Default: off.** Directly reachable instances ignore these headers.
- **`true`:** only valid behind a trusted proxy that sanitizes or overwrites the
  headers.

Correct setup:

```text
Client -> HTTPS -> Traefik -> HTTP -> app (not publicly reachable)
```

Set:

```env
TRUST_PROXY=true
COOKIE_SECURE=auto
```

Direct exposure or local development:

```env
TRUST_PROXY=false
COOKIE_SECURE=false   # unless you terminate TLS yourself
```

Consequences of a wrong setting:

- Spoofed `X-Forwarded-For` can create a new rate-limit bucket per request and
  bypass login throttling.
- Spoofed `X-Forwarded-Proto: https` over plain HTTP can make the server emit a
  `Secure` cookie that the browser will not send back, causing login failures.

### Residual risk: forwarded-header parsing

The current implementation uses the **first** `X-Forwarded-For` value when proxy
trust is enabled. A proxy that appends to a client-supplied header instead of
overwriting it can therefore pass a spoofed leftmost value. A stricter future
implementation should trust only configured proxy IPs/CIDRs and select the
rightmost untrusted hop. Until then, ensure Traefik overwrites/sanitizes the
headers and the app port is not directly reachable.

## Tenant isolation

Routes derive the user from the authenticated session, never from request
bodies. Repositories apply ownership or project-membership checks according to
the resource: personal data is user-scoped, while shared project data is
available to members with the required role. Tests cover list and single-object
access, including attachments, subtasks, comments, history and tags.

## Attachments

- Uploads are limited (15 MB JSON body, ~10 MB image).
- MIME type is validated; only image types are accepted.
- Downloads are allowed to the uploader or a member of the attachment's project
  and are served with `Content-Security-Policy: default-src 'none'; sandbox`.
- Attachment URLs are `GET /api/attachments/<id>`.

## Web security headers

Every response gets:

- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: same-origin`
- `X-Frame-Options: DENY`

`public/index.html` adds a Content-Security-Policy for the UI. JSON responses use
`Cache-Control: no-store`.

## Secrets and configuration

- `SESSION_SECRET` must be a long random value in production.
- `POSTGRES_PASSWORD` must be strong and unique.
- Never commit `.env` or tokens.
- Remove `BOOTSTRAP_PASSWORD` after the first user is created.
- Backups contain all user data; protect and encrypt them.

## Production checklist

- [ ] HTTPS only, via Traefik
- [ ] App published on `127.0.0.1` or an internal network only
- [ ] `TRUST_PROXY=true` only behind a trusted proxy
- [ ] `COOKIE_SECURE=auto`/`true` with HTTPS
- [ ] Strong `SESSION_SECRET`, `POSTGRES_PASSWORD`
- [ ] Bootstrap credentials removed
- [ ] Backups tested
- [ ] `/healthz` monitored
- [ ] Dependencies updated and CI green

## Known hardening opportunities

- Trusted-proxy CIDR/hop configuration and rightmost-hop selection for
  `X-Forwarded-For`.
- Shared rate-limit store for multi-instance deployments.
- Optional TOTP/second factor.
- Automatic dependency and container scanning in CI.
