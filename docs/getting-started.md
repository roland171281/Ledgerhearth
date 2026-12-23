# Getting started

This guide gets a local development instance and the test suites running.
For production, see [operations.md](operations.md).

## Requirements

- **Node.js 22+** and npm
- Git
- macOS/Linux shell (the helper scripts are POSIX shell scripts)
- For browser E2E: Chrome/Chromium and `playwright-core` (installed by `npm ci`)
- Optional: `xvfb` for the Electron smoke test on headless Linux

## Install

```sh
git clone https://github.com/roland171281/myTODOs.git Ledgerhearth
cd Ledgerhearth
git checkout roland171281/Hosting
npm ci
```

The public GitHub repository still has its historical `myTODOs` name; the
clone directory uses the current Ledgerhearth product name. See
[operations.md](operations.md) for the repository destination note.

> Use `npm ci` for reproducible installs. Use `npm install` only when you
> intentionally change dependencies or the lockfile.

## Start the local server

```sh
./start-server.sh
```

What it does:

- listens on `http://127.0.0.1:3000`
- sets `HOST=127.0.0.1`, `PORT=3000`, `COOKIE_SECURE=false`
- if `DATABASE_URL` is not set, starts embedded PostgreSQL (PGlite) in
  `data/pg-dev`

Open <http://127.0.0.1:3000>. With no users in the database, the app shows the
first-run setup screen. The first account becomes an administrator.
Administrators can manage user accounts; normal members can use their own data
and projects shared with them.

Stop the server with `Ctrl+C`. The PGlite database and attachments remain under
`data/` (ignored by Git).

### Alternative server commands

```sh
npm run server    # node server/index.js with your current environment
HOST=0.0.0.0 PORT=3000 ./start-server.sh
```

### Desktop client

The Electron client is a thin client and expects a running server:

```sh
./start.sh
# or
LEDGERHEARTH_URL=http://127.0.0.1:3000 npm start
```

The first start without a configured URL shows the connect dialog. The URL is
stored in Electron's `userData/config.json`. See [desktop.md](desktop.md).

## Tests

```sh
npm test                      # all suites (fast + E2E)
./scripts/run-tests.sh fast   # no browser E2E
./scripts/run-tests.sh unit   # unit tests only
./scripts/run-tests.sh api    # API/integration + migration
./scripts/run-tests.sh e2e    # Playwright browser E2E
./scripts/run-tests.sh list   # show suite contents
```

By default the runner uses Electron as the Node runtime, so a separate `node` on
`PATH` is not required locally. CI sets `ELECTRON_BIN` to Node 22. Suites run
sequentially in separate processes because combined runs with
PGlite/Playwright can hang in some environments.

### Browser E2E prerequisites

The default Chrome path is `/usr/bin/google-chrome-stable`. Override it with:

```sh
CHROME_BIN=/path/to/chrome ./scripts/run-tests.sh e2e
```

The tests launch a real headless Chrome via `playwright-core` and start a real
HTTP server with in-memory PGlite.

### Electron smoke test

```sh
npm run test:desktop
```

On headless Linux this uses `xvfb-run` and `--no-sandbox`. It loads
`desktop/connect.html` with the real preload bridge and verifies the title and
`window.electronBridge`.

### Verbose output

```sh
./scripts/run-tests.sh all --verbose
```

Use this when you need the full TAP output or a failure is not visible in the
summarized progress display.

## Continuous integration

GitHub Actions runs `.github/workflows/ci.yml` on pushes to `main` and
`roland171281/**`, on pull requests, and manually:

1. `npm ci`
2. resolve Chrome/Chromium
3. `./scripts/run-tests.sh all --verbose`
4. Electron/Xvfb smoke test

## Next steps

- [Architecture](architecture.md)
- [Development](development.md)
- [API](api.md)
- [Troubleshooting](troubleshooting.md)
