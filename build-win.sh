#!/bin/sh
# Builds the Windows test package: dist-win/myTODOs-windows.zip
# Contains the app + Windows Electron; testers unpack and run start.cmd (no Node needed).
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
VERSION=$(node -e "console.log(require('$DIR/node_modules/electron/package.json').version)")
STAGE="$DIR/dist-win"
rm -rf "$STAGE"
mkdir -p "$STAGE/myTODOs"

# App files (Electron thin client)
cd "$DIR"
cp main.js mcp-server.js package.json README.md "$STAGE/myTODOs/"
cp -r public desktop mcp "$STAGE/myTODOs/"

# Download Windows Electron (win32/x64)
mkdir -p /tmp/win-electron && cd /tmp/win-electron
[ -f package.json ] || echo '{ "name": "electron-win", "version": "1.0.0" }' > package.json
npm_config_platform=win32 npm_config_arch=x64 npm install --no-save "electron@$VERSION" >/dev/null 2>&1
cp -r node_modules/electron/dist "$STAGE/myTODOs/electron"

# Windows start script
cat > "$STAGE/myTODOs/start.cmd" <<'EOF'
@echo off
rem Starts myTODOs - data lives in the "data" folder next to this file
cd /d "%~dp0"
start "" "electron\electron.exe" .
EOF

# Package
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
