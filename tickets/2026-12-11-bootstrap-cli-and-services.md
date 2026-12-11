# Bootstrap CLI, profiles and services

## Goal
Make installation, local start, test environments and service setup predictable
without manual clone/npm/port/token/systemd steps. One CLI orchestrates the
existing, tested scripts instead of reimplementing backup, upgrade or server
startup logic.

## Decisions
- Support **both** service models explicitly:
  - `--user`: systemd user units, rootless Podman, XDG paths, `enable-linger`.
  - `--system`: system units with a dedicated `mytodos` user, `/etc/mytodos`,
    `/var/lib/mytodos`, `/var/backups/mytodos`.
- Never mix user and system paths/units silently.
- Keep existing scripts as internal building blocks:
  `start-server.sh`, `test-env/*`, `scripts/upgrade.js`,
  `scripts/upgrade-helper.js`.
- Helper runs as a separate unit so it survives app updates.
- Private repository bootstrap: public signed installer/checksum plus
  short-lived `gh`/read-only token at download time. No long-lived token in the
  installer or profile.
- No `curl | sh` without checksum/signature verification.

## CLI
Proposed executable: `mytodos` (thin wrapper around a Node CLI in the repo).

```text
mytodos doctor
mytodos status [profile]
mytodos start <profile>
mytodos stop <profile>
mytodos restart <profile>
mytodos logs <profile>
mytodos backup <profile> [--output <file>]
mytodos upgrade <profile> --to <tag>
mytodos service install --user|--system <profile>
mytodos service uninstall --user|--system <profile>
mytodos env create <name> --mode pglite|postgres --port <port>
mytodos env reset <name>
```

`doctor` checks Node, Podman, Compose provider, ports, disk, permissions,
linger, health and version drift.

## Profiles
User mode:

```text
~/.config/mytodos/profiles/<profile>.env
~/.local/share/mytodos/<profile>/data
~/.local/share/mytodos/<profile>/backups
```

System mode:

```text
/etc/mytodos/profiles/<profile>.env
/var/lib/mytodos/<profile>
/var/backups/mytodos/<profile>
```

Profile schema must include at least:

- mode (`pglite`/`postgres`)
- checkout path and ref
- app host/port
- helper host/port
- PGlite data dir or PostgreSQL/Compose project + file
- backup dir
- session/helper token files
- service mode (`user`/`system`)
- health/version URLs
- log destination

Profiles must be collision-checked for ports, paths and Compose project names.
Secrets stay `0600`; logs must not print them.

## Services
Template units:

```text
mytodos@<profile>.service
mytodos-helper@<profile>.service
```

- PGlite: native Node process.
- PostgreSQL: Podman Compose wrapper.
- `Restart=on-failure`, journald logging.
- User mode calls `loginctl enable-linger` (or documents the required step).
- System mode requires root to install and uses a dedicated `mytodos` user.
- Static maintenance page is part of the service/update setup.

## Test environments
`env create` makes an independent clone on `main` with its own:

- port and helper port
- data and backup dirs
- session/helper secrets
- Compose project/volume (PostgreSQL)
- health/version URLs

Production and test profiles stay fully isolated. `env reset` removes only the
selected profile’s test data/volume after confirmation.

## Phases
1. Profile specification + CLI wrapper (`doctor/status/start/stop/restart/logs`).
2. `env create/reset` for PGlite and PostgreSQL with hard isolation.
3. `service install` for both `--user` and `--system`, including separate helper
   unit.
4. `backup/upgrade` orchestration with lock, backup and rollback.
5. Public signed `install.sh` bootstrap and release checksums.

## Acceptance criteria
- A fresh user can create a profile and start the app with one CLI command.
- Both service modes install working, separate app/helper units.
- Existing manual installations can be migrated without data loss.
- Profiles cannot collide on ports, paths or Compose projects.
- `doctor` reports actionable errors before start/update.
- Backup and upgrade use the existing verified backup/rollback paths.
- Secrets never appear in logs or normal CLI output.
- Tests cover profile parsing/collisions, service file generation, env
  create/reset and CLI error handling.
