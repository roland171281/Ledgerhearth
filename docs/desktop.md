# Desktop client

The Electron app is a **thin client**: it loads the web UI from the Ledgerhearth
server. It does not keep a local task database.

## Start

Requirements: Node.js 22+ and `npm ci` in the repository. The desktop app needs a
running server (local or remote).

```sh
./start.sh
# or
LEDGERHEARTH_URL=http://127.0.0.1:3000 npm start
# or
LEDGERHEARTH_URL=https://todos.example.org npm start
```

`start.sh` uses the Electron binary from `node_modules` and passes
`--no-sandbox` by default. Override with `ELECTRON_ARGS`.

## First start

Without a configured server URL, the app shows
[`desktop/connect.html`](../desktop/connect.html). Enter the server URL; it is
validated as `http://` or `https://` and stored in the Electron `userData`
directory as `config.json`.
The app continues to use the existing `mytodos` user-data directory after the
Ledgerhearth rename, preserving the saved server URL and window state.

Change it later via **Account → Change server URL**.

## Architecture

| File | Responsibility |
|---|---|
| `desktop/main.js` | Electron app lifecycle, IPC registration |
| `desktop/window.js` | Window creation, bounds persistence, origin/navigation guard |
| `desktop/ipc.js` | External links, clipboard image, screenshot launcher, config, titlebar |
| `desktop/config.js` | `window.json`/`config.json`, URL validation |
| `desktop/preload.js` | Narrow `window.electronBridge` API |
| `desktop/connect.html` | Server connection dialog |
| `main.js` (root) | Compatibility wrapper requiring `desktop/main.js` |

Security defaults:

- `contextIsolation: true`
- `nodeIntegration: false`
- external navigation is denied and opened in the system browser
- only http/https external URLs and the configured server origin are allowed
- the renderer gets a small bridge, not Node.js

## Window state

Window size, position, and maximized state are stored in
`userData/window.json` and restored on the next start.

## Screenshots and clipboard

The renderer can request:

- the current clipboard image (`readClipboardImage`)
- a system screenshot tool (`launchScreenshot`)
- a titlebar overlay color update on Windows

On Linux the launcher tries the desktop-specific tool (Niri, GNOME, KDE, XFCE)
and common fallbacks (flameshot, spectacle, grim/slurp, maim). Override the whole
command with `LEDGERHEARTH_SCREENSHOT_CMD`. The legacy
`MYTODOS_SCREENSHOT_CMD` name remains supported. Without a tool, the UI falls
back to "image from clipboard".

## Windows package

```sh
./build-win.sh
```

The script:

1. copies the app, `public/`, `desktop/`, `mcp/`, root wrappers, and metadata
2. downloads the matching Windows Electron build
3. creates `start.cmd`
4. writes `dist-win/Ledgerhearth-windows.zip`

Tester instructions: unzip, run `start.cmd`, enter the server URL. No Node.js or
npm is required on the tester machine.

## Smoke test

```sh
npm run test:desktop
```

On headless Linux this runs under `xvfb-run` with `--no-sandbox`. The test loads
`desktop/connect.html` with the real preload bridge, then checks the page title
and `window.electronBridge`.

CI runs the same test after the normal suites.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Blank window / no connect dialog | Check `desktop/` and `public/` are present; check the console |
| Connect dialog loops | Verify the URL is reachable and uses `http(s)://` |
| `ERR_FAILED` under headless Linux | Run with `xvfb-run` and `--no-sandbox` |
| Login works in browser but not desktop | Check `COOKIE_SECURE`/`TRUST_PROXY` and the server URL scheme |
| Screenshot button does nothing | Install a supported tool or set `LEDGERHEARTH_SCREENSHOT_CMD` (legacy alias: `MYTODOS_SCREENSHOT_CMD`) |
| Window position off-screen | Delete `userData/window.json` and restart |

See [troubleshooting.md](troubleshooting.md) for server-side issues.
