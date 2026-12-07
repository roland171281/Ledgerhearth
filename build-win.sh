#!/bin/sh
# Baut das Windows-Testpaket: dist-win/myTODOs-windows.zip
# Contains the app + Windows Electron — tester unpacks and runs start.cmd (no Node needed).
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
VERSION=$(node -e "console.log(require('$DIR/node_modules/electron/package.json').version)")
STAGE="$DIR/dist-win"
rm -rf "$STAGE"
mkdir -p "$STAGE/myTODOs"

# App-Dateien (Electron Thin Client)
cd "$DIR"
cp main.js preload.js connect.html mcp-server.js package.json README.md "$STAGE/myTODOs/"
cp -r public "$STAGE/myTODOs/"

# Windows-Electron (win32/x64) laden
mkdir -p /tmp/win-electron && cd /tmp/win-electron
[ -f package.json ] || echo '{ "name": "electron-win", "version": "1.0.0" }' > package.json
npm_config_platform=win32 npm_config_arch=x64 npm install --no-save "electron@$VERSION" >/dev/null 2>&1
cp -r node_modules/electron/dist "$STAGE/myTODOs/electron"

# Windows-Startskript
cat > "$STAGE/myTODOs/start.cmd" <<'EOF'
@echo off
rem Startet myTODOs - Daten liegen im Ordner "data" neben dieser Datei
cd /d "%~dp0"
start "" "electron\electron.exe" .
EOF

# Packen
cd "$STAGE"
python3 - <<'EOF'
import zipfile, os
with zipfile.ZipFile('myTODOs-windows.zip', 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for root, dirs, files in os.walk('myTODOs'):
        for f in files:
            p = os.path.join(root, f)
            z.write(p, p)
print('OK:', os.path.abspath('myTODOs-windows.zip'))
EOF
