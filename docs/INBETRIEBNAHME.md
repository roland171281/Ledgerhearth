# myTODOs Hosting – Komplett-Inbetriebnahme

## 1. Voraussetzungen

- Linux-Server mit **Podman** + `podman compose` (oder `podman-compose`)
- **Traefik** als Reverse Proxy für HTTPS (empfohlen für Produktivbetrieb)
- **Git**
- Optional lokal: Node.js >= 18 (für CLI-Skripte/Electron/MCP außerhalb Container)

Repo/Branch für diesen Stand:

```bash
git clone https://github.com/roland171281/myTODOs.git
cd myTODOs
git checkout roland171281/Hosting
# Update später:
git pull origin roland171281/Hosting
```

---

## 2. Produktiv-Deployment (Podman + PostgreSQL + Traefik)

### 2.1 Konfiguration

```bash
cp .env.example .env
```

`.env` mindestens anpassen:

```env
HOST_PORT=3000

POSTGRES_DB=mytodos
POSTGRES_USER=mytodos
POSTGRES_PASSWORD=<starkes-passwort>

# wichtig: langer Zufallswert
SESSION_SECRET=<openssl rand -hex 32>

# hinter Traefik/HTTPS: auto erkennt X-Forwarded-Proto
COOKIE_SECURE=auto
# nur setzen, wenn die App ausschließlich über einen vertrauenswürdigen Proxy erreichbar ist
TRUST_PROXY=true

# optional: ersten User beim ersten Start automatisch anlegen
# BOOTSTRAP_USER=roland
# BOOTSTRAP_PASSWORD=<start-passwort>
# BOOTSTRAP_DISPLAY_NAME=Roland
```

Secret erzeugen:

```bash
openssl rand -hex 32
```

### 2.2a `TRUST_PROXY` richtig setzen

`TRUST_PROXY=true` bedeutet: Der Server glaubt `X-Forwarded-For` und `X-Forwarded-Proto`.
Das ist nur korrekt, wenn ein vertrauenswürdiger Reverse-Proxy (hier Traefik) davorsteht und die App **nicht direkt** erreichbar ist.

- **Hinter Traefik:** `TRUST_PROXY=true` (dieses Compose-Setup bindet die App nur an `127.0.0.1`).
- **Direkt erreichbar / lokale Entwicklung:** `TRUST_PROXY=false`.
- **Falsch:** `TRUST_PROXY=true` bei öffentlich erreichbarem App-Port — dann lassen sich Login-Rate-Limits per gefälschtem `X-Forwarded-For` umgehen.


### 2.2b Stack starten

```bash
podman compose up -d --build
```

Prüfen:

```bash
podman compose ps
curl -s http://127.0.0.1:3000/healthz
# erwartet: {"ok":true,"db":"pg"}
```

Logs:

```bash
podman compose logs -f app
podman compose logs -f db
```

Die App bindet nur auf `127.0.0.1:${HOST_PORT:-3000}` (siehe `podman-compose.yml`) – externen Zugriff über Traefik.

### 2.3 Traefik einbinden

Vorlage: `deploy/traefik-dynamic.example.yml` in deinen Traefik File-Provider übernehmen und Domain anpassen:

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
          flushInterval: -1   # wichtig für SSE /api/events
        servers:
          - url: "http://127.0.0.1:3000"
```

**Wichtig:** `flushInterval: -1`, sonst kommen Live-Updates (SSE) gepuffert/verzögert.

---

## 3. Erster Benutzer / Login

Drei Wege:

1. **Ersteinrichtung im Browser**: Wenn noch kein User existiert, zeigt die App beim ersten Öffnen die Ersteinrichtung.
2. **Bootstrap per `.env`**: `BOOTSTRAP_USER`, `BOOTSTRAP_PASSWORD`, optional `BOOTSTRAP_DISPLAY_NAME` setzen, dann Container neu starten.
3. **CLI im laufenden Container**:

```bash
podman compose exec app node scripts/create-user.js roland "<passwort>" "Roland"
# optional direkt mit MCP-Token:
podman compose exec app node scripts/create-user.js roland "<passwort>" "Roland" --token
```

Danach: `https://todos.example.org` öffnen und anmelden.

---

## 4. Alte `data.json` migrieren (optional)

Nur nötig, wenn du von der alten lokalen Single-User-Variante migrierst. Script ist idempotent und schreibt `appimg:///...`-Bildreferenzen auf `/api/attachments/<id>` um.

Dateien in den App-Container kopieren und Migration ausführen:

```bash
podman compose cp data/data.json app:/tmp/data.json
podman compose cp data/attachments app:/tmp/attachments   # falls vorhanden

podman compose exec app node scripts/migrate-json-to-pg.js \
  --user roland \
  --password "<passwort>" \
  --file /tmp/data.json \
  --attachments /tmp/attachments
```

Wenn der User schon existiert, reicht `--user`; `--password` wird nur zum Neuanlegen benötigt.

---

## 5. Electron Thin Client (Desktop)

Der Desktop-Client speichert keine Daten lokal, sondern verbindet sich mit dem Server.

```bash
npm install
MYTODOS_URL=https://todos.example.org npm start
# oder
./start.sh
```

- Beim ersten Start ohne konfigurierte URL erscheint der Connect-Dialog (`desktop/connect.html`).
- Server-URL wird in `userData/config.json` gespeichert; änderbar über **Konto → Server-URL ändern**.
- Windows-Paket bauen: `./build-win.sh` (erzeugt `dist-win/myTODOs-windows.zip`).

---

## 6. MCP-Server (KI-Zugriff)

`mcp-server.js` läuft per stdio und spricht über REST+Bearer-Token mit der API. Keine npm-Abhängigkeiten, nur Node.js >= 18.

1. In der Web-App anmelden → **Konto** → **API-Token erzeugen** (`mtd_...`).
2. MCP-Client konfigurieren (Claude Desktop/Cursor/Orca `mcp.json`):

```json
{
  "mcpServers": {
    "mytodos": {
      "command": "node",
      "args": ["/absoluter/pfad/zu/myTODOs/mcp-server.js"],
      "env": {
        "MYTODOS_API_URL": "https://todos.example.org",
        "MYTODOS_API_TOKEN": "mtd_..."
      }
    }
  }
}
```

Test lokal:

```bash
MYTODOS_API_URL=https://todos.example.org \
MYTODOS_API_TOKEN=mtd_... \
node mcp-server.js
```

Änderungen über MCP erscheinen live in offenen Web/Electron-Sessions und in der Task-Historie als MCP-Akteur.

---

## 7. Betrieb

### Update deployen

```bash
git pull origin roland171281/Hosting
podman compose up -d --build
```

Schema-Init läuft beim App-Start automatisch (`initSchema`). DB-Volume bleibt erhalten.

### Backup

```bash
mkdir -p backups
podman compose exec db pg_dump -U mytodos mytodos > backups/mytodos-$(date +%F-%H%M).sql
```

### Restore

```bash
cat backups/mytodos-YYYY-MM-DD-HHMM.sql | podman compose exec -T db psql -U mytodos -d mytodos
```

*Restore am besten in ein passendes/leeres Ziel oder nach sauberem Neuaufsetzen durchführen.*

### Nützliche Kommandos

```bash
podman compose ps
podman compose logs -f app
podman compose restart app
podman compose down          # stoppt, behält pgdata-Volume
# podman compose down -v     # ACHTUNG: löscht auch DB-Volume
```

---

## 8. Lokaler Testbetrieb (ohne Podman/Traefik)

Für schnellen Test/Entwicklung; nutzt eingebettetes PGlite in `data/pg-dev`, falls `DATABASE_URL` nicht gesetzt ist.

```bash
npm install
./start-server.sh
# oder
npm run server
```

Öffnen: `http://127.0.0.1:3000`. Tests:

```bash
npm test
```

> `scripts/seed-test-data.js` erzeugt Testdaten – **nicht in Produktivdatenbanken** verwenden.
