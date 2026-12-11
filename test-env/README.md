# Test environments

Both instances run the **committed main checkout** (the directory above this
folder). They do not use production data, ports, backups or sessions.

| Instance | URL | Helper | Data |
|---|---|---|---|
| PGlite | `http://127.0.0.1:3100` | `3110` | `test-env/data/pglite` |
| PostgreSQL | `http://127.0.0.1:3200` | `3210` | Compose volume `pgdata` |

## PGlite

```sh
./test-env/start-pglite.sh
./test-env/status.sh
./test-env/stop.sh
```

The script starts `start-server.sh` with isolated PGlite data, backups, PID
files, session secret and helper token. It is safe to run beside production on
`3000`.

## PostgreSQL

Prerequisite: a working `podman compose` provider.

```sh
./test-env/start-postgres.sh
./test-env/status.sh
./test-env/stop.sh
```

`start-postgres.sh` creates `test-env/postgres.env` on first use (random
database password, session secret and helper token), starts a host helper on
`3210`, then starts Compose project `mytodos-test-postgres` on `3200`.

The helper is reachable from the app container via
`host.containers.internal:3210`; it allows private container networks only and
requires the shared token. Keep port `3210` firewalled from public networks.

## Upgrade tests

Both instances expose the normal System tab and the one-click helper. Use a
newer release than the code currently checked out in the main worktree, for
example update from `v1.1.2` to `v1.1.3`, then verify:

- backup is listed as verified
- restart shows “Server startet neu…”
- session stays valid
- health/version and commit match the target release
- rollback can be exercised in a separate run

## Reset

```sh
./test-env/reset.sh
```

This removes only `test-env/data`, `run`, `backups`, `logs`, `postgres.env` and
the Compose test volume. Production is untouched.
