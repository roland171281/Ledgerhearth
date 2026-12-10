# Upgrade function for hosted myTODOs

## Goal
Give administrators a safe, observable way to see the installed version and,
in later phases, prepare and run an application upgrade including database
migrations. The web process must never update itself in place.

## Decisions
- Primary target: Podman/rootless systemd; keep the host updater as
  container-agnostic as practical.
- Update source: GitHub Releases/tags or immutable image digests, never a
  moving branch.
- Phase 3 shows the exact upgrade command first. One-click upgrades are
  optional and only through a narrowly scoped host helper.
- App and DB compatibility are explicit: the app refuses to start when the DB
  schema is newer than the app knows about.

## Phases

### Phase 1: version and compatibility (this ticket)
- [ ] `package.json` is the single app-version source.
- [ ] Add build metadata (`commit`, `buildTime`) from environment or git.
- [ ] Add migration `008_app_meta.sql` with `app_meta(key, value, updated_at)`.
- [ ] Migrator records `schema_version` after applying migrations and refuses
      a DB whose schema is newer than the app.
- [ ] Public `GET /api/version` returns app version, commit, build time,
      schema version, target schema, minimum compatible schema, database mode
      and compatibility.
- [ ] Admin settings tab `System` shows app version, schema version, commit,
      build time, database and compatibility (read-only).
- [ ] Footer version line is loaded from `/api/version` instead of being
      hardcoded.
- [ ] Tests: version endpoint, migrator metadata, future-schema refusal,
      admin System tab.
- [ ] Docs updated.

### Phase 2: host updater
- [x] `scripts/upgrade.sh`/`.js` with lock, preflight, stop, consistent
      backup, checkout/build, start/migrate and healthcheck.
- [x] PGlite: stop app, copy data dir, verify backup. PostgreSQL: streamed
      `pg_dump` with header/hash verification.
- [x] Backup must exist and be verified before any migration.
- [x] Rollback = previous release + DB restore; PGlite backup/restore is
      covered by tests. Full apply/rollback staging run still pending.
- [x] Audit log for check/apply/rollback.
- [ ] Maintenance page/mode is deferred to Phase 3.

### Phase 3: UI and update check
- [x] Check GitHub Releases/tags, show release notes.
- [x] Show last verified backup and upgrade status.
- [x] Static maintenance page at proxy level during downtime.
- [x] Show command as the safe default.

### Phase 4: optional one-click
- [x] Restricted host helper with fixed command API (no free-form shell).
- [x] Re-authentication, same-origin/confirmation header, rate limit.
- [ ] Patch-only auto-update only after operational experience (not implemented;
      manual one-click only).

## Risks / constraints
- PGlite is in-process: no `pg_dump`; file copy only while stopped.
- Migrations are forward-only; a failed migration needs a DB restore.
- Sessions live in the DB, so restoring the DB also rolls sessions back.
- Do not expose update checks if a self-hoster disables them.

## Status
Phase 1–3 are live. Phase 4 adds the optional loopback upgrade helper and the
admin one-click upgrade button. It stays opt-in: without
`MYTODOS_UPGRADE_HELPER_URL`/`MYTODOS_UPGRADE_HELPER_TOKEN` the UI keeps the
command-only workflow. Proxy/container wiring for the helper and a full staging
apply/rollback run remain deployment checks before production use.

## Acceptance criteria (Phase 1)
- `/api/version` works without authentication and exposes no secrets.
- `schema_version` is written by the migrator, not by app code.
- A newer DB schema produces a clear startup failure.
- Admin sees the System tab; members do not.
- Existing tests stay green; new tests cover the points above.
