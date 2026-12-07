# myTODOs (Hosting Edition)

[![CI](https://github.com/roland171281/myTODOs/actions/workflows/ci.yml/badge.svg)](https://github.com/roland171281/myTODOs/actions/workflows/ci.yml)

**Eine Multi-User GTD-To-do-App für Web & Desktop (Windows / Linux)** — mit Tagebuch, Zeiterfassung, Unteraufgaben, Tag-Verwaltung, **Trac-ähnlicher Aufgaben-Historie (inkl. Papierkorb)**, zentraler **PostgreSQL**-Datenbank und einem **MCP-Server**, über den eine KI (Claude, Cursor, Orca, …) deine Aufgaben direkt lesen, bearbeiten und alte Stände prüfen kann.

> 🐘 Zentrale PostgreSQL-DB im Podman-Container · 🌐 Browser-UI hinter Traefik · 🖥️ Electron als Thin Client · 👥 Multi-User mit Login & API-Tokens · 🔄 Live-Sync via SSE
>
> *Hinweis:* Die ursprüngliche, rein lokale Single-User-Variante (`data/data.json` ohne Server) liegt unverändert auf dem Branch `main`.

---

## Das Prinzip

myTODOs folgt **Getting Things Done (GTD)**: Alles landet erst in der **INBOX**, wird dort geklärt und wandert dann dorthin, wo es hingehört —

| Liste | Bedeutung |
|---|---|
| 📥 **INBOX** | Sammelbecken — hier muss nichts fertig gedacht sein |
| 🔥 **WORKING ON** | Worauf du *jetzt* arbeitest (ideal: nur 1 Aufgabe) |
| 🗂️ **BACKLOG** | Konkrete Vorhaben, die warten |
| ⏳ **WAITING** | Bei anderen, mit „wartet auf: …“ |
| ✅ **DONE** | Erledigt — inkl. Zeitpunkt (rückdatierbar) + Link zum **Papierkorb** |
| 📋 **OVERVIEW** | Kanban-Board über alle offenen Listen |
| 🏷️ **TAGS** | Tag-Verwaltung (umbenennen, zusammenführen, löschen) |
| 📅 **DIARY / Tagebuch** | Was wurde wann gemacht — Stunden + Kommentare pro Tag |

![myTODOs – Inbox mit Sidebar](docs/screenshots/inbox-sidebar.png)

---

## Funktionen

### Aufgaben & Unteraufgaben
- **Schnellerfassen** direkt in der Liste (Enter) oder über „＋ Neue Aufgabe“ — neue Aufgaben landen **im Bereich, in dem du gerade stehst**
- **Schwebendes Overlay** statt Seitenwechsel: Aufgabe öffnen, bearbeiten, schließen (`Esc`)
- **Mausrad im Overlay**: Liste, Priorität (`1–5`, 1 = kritisch … 5 = niedrig, Default P5) und Fälligkeitsdatum (`±1 Tag`) direkt per Mausrad ändern
- **Rich-Text-Beschreibung**: Fett/Kursiv/Unterstrichen, Listen, **Checklisten**, H2, **Links** (öffnen extern im Browser), **Bilder** (`Strg+V`, Drag&Drop oder Datei — in der Größe ziehbar, zentral in Postgres unter `/api/attachments/<id>` gespeichert)
- **Unteraufgaben**: eigene Leiste links im Overlay, eigene Häkchen + Rich-Text-Notiz, per Drag & Drop sortierbar (`☐ 1/3`-Badge)
- **Suche, Tag-Filter & Sortierung** in jeder Liste:
  - **Suche** über Titel, Tags, Warte-auf und Beschreibung
  - **Tag-Filter** über ein Popover (Suchfeld, Nutzungszähler, Mehrfachauswahl); aktive Tags bleiben als entfernbare Chips sichtbar, „Alle löschen“ räumt auf
  - **Sortier-Pills**: Priorität, Fälligkeit, Erstellt, Titel direkt wählbar (`Wartet auf` / `Fortschritt` unter „Mehr“); erneuter Klick dreht die Richtung. Leere Werte stehen immer am Ende, die Wahl wird pro Liste gespeichert
  - Die **OVERVIEW**-Spalten nutzen dieselben Pills (eine Sortierung für alle Spalten)

### Kommentare & Verlauf (Trac-Stil)
- **Kommentare (Journal)**: pro Aufgabe, getrennt von der Beschreibung, mit Datum/Uhrzeit; Quick-Add im Tagebuch und via MCP (`add_comment`)
- **📜 Verlauf (Task-History)**: jede Änderung an Feldern, Tags, Unteraufgaben oder Arbeitszeiten wird als Revision (`#1`, `#2`, …) samt Zeitstempel und Akteur (`web` / `mcp`) protokolliert
  - Kontinuierliche Texteingaben (Titel/Notiz) innerhalb von 45 Sekunden werden automatisch zu einer sauberen Revision zusammengefasst (kein Buchstaben-Spam)
  - **Wort-Diff** für Änderungen an der Beschreibung
  - **Stand ansehen**: schreibgeschützte Zeitreise-Vorschau jeder früheren Revision
  - **Wiederherstellen**: setzt eine Aufgabe auf einen alten Stand zurück (und legt dafür wieder eine neue Revision an)
- **🗑 Papierkorb**: gelöschte Aufgaben bleiben mit ihrem letzten Snapshot erhalten und lassen sich aus der `DONE`-Ansicht (oder per MCP `restore_task`) wiederherstellen

### Zeit & Tagebuch
- Pro Tag: **AUFGABEN** (Stunden pro Aufgabe, Mausrad = `±0,5 h`) und **🌐 Sonstiges (ohne Task)** für Meetings, Retro, Support
- Tagesnotizen (Rich-Text), „Erledigt an diesem Tag“ mit Zeitstempeln
- Sidebar-Tagesliste mit Sofort-Statistik (`MO 23.11. · 2hrs / 3tsk`), inklusive nächstem Tag zum Vorausplanen

### Multi-User & Sicherheit
- Strikte Mandantentrennung per `user_id` auf allen Aufgaben, Tagen, Tags, Verläufen und Bild-Anhängen
- Passwort-Hashing über `crypto.scrypt` (`timingSafeEqual`), signierte `HttpOnly`-Session-Cookies (`COOKIE_SECURE=auto`)
- `TRUST_PROXY` ist standardmäßig **aus**: Proxy-Header werden nur hinter einem vertrauenswürdigen Reverse-Proxy berücksichtigt
- **Konto-Verwaltung** in der Sidebar: Passwort ändern, **API-Tokens** (`mtd_...`) für `mcp-server.js` erzeugen/widerrufen, Abmelden
- **Sprache (Deutsch/Englisch)** und **Darstellung (Theme + Akzentfarbe)** werden pro Benutzer gespeichert und geräteübergreifend synchronisiert

---

## Schnellstart: Lokale Testumgebung (ohne Podman / Traefik)

Für lokale Tests braucht es weder Postgres noch Traefik: Fehlt `DATABASE_URL`, startet der Server automatisch mit eingebettetem PostgreSQL (`@electric-sql/pglite` unter `data/pg-dev`).

```sh
# 1. Abhängigkeiten installieren (einmalig)
npm install

# 2. Lokalen Testserver auf http://127.0.0.1:3000 starten
./start-server.sh
```

Danach **`http://127.0.0.1:3000`** im Browser öffnen. Beim ersten Start ohne Benutzer erscheint automatisch die **Ersteinrichtung** für den ersten Account.

### Automatisierte Tests ausführen

```sh
npm test
```

CI läuft über GitHub Actions (`.github/workflows/ci.yml`): Node 22, `npm ci`, Chrome für Playwright, `./scripts/run-tests.sh all --verbose` und ein Electron-Smoke-Test unter Xvfb (`npm run test:desktop`).

---

## Produktivbetrieb mit Podman & Traefik

Das Setup startet zwei Container über `podman-compose.yml`:
1. **`db`** (`postgres:17-alpine`) mit persistentem Volume `pgdata` (nur intern im Container-Netz erreichbar)
2. **`app`** (`Containerfile`, `node:22-alpine`) gebunden an **`127.0.0.1:${HOST_PORT:-3000}:3000`**

### 1. Konfiguration anlegen

```sh
cp .env.example .env
# In .env mindestens POSTGRES_PASSWORD und SESSION_SECRET setzen (z.B. openssl rand -hex 32)
```

### 2. Stack bauen und starten

```sh
podman compose up -d --build
```

Status prüfen:
```sh
curl -s http://127.0.0.1:3000/healthz
# -> {"ok":true,"db":"pg"}
```

### 3. Traefik einbinden

Eine fertige Vorlage für den Traefik File-Provider liegt unter [deploy/traefik-dynamic.example.yml](deploy/traefik-dynamic.example.yml). Wichtig ist `flushInterval: -1`, damit SSE-Live-Updates (`/api/events`) ohne Buffering durchgereicht werden.

### 4. Backup (PostgreSQL)

```sh
podman compose exec db pg_dump -U mytodos mytodos > backup-$(date +%F).sql
```

---

## Benutzer anlegen & bestehende `data.json` migrieren

### Benutzer per CLI anlegen (optional inkl. MCP-Token)

```sh
node scripts/create-user.js roland "<passwort>" "Roland" --token
```

Im laufenden Podman-Container:
```sh
podman compose exec app node scripts/create-user.js roland "<passwort>" "Roland" --token
```

### Alte lokale Daten (`data/data.json` + Bilder) importieren

```sh
node scripts/migrate-json-to-pg.js --user roland --password "<passwort>" --file data/data.json
```

Das Skript ist **idempotent** (bereits importierte Tasks/Anhänge werden übersprungen) und schreibt alle `appimg:///<datei>`-Referenzen in Aufgaben-, Unteraufgaben- und Tagesnotizen automatisch auf `/api/attachments/<id>` um.

---

## Electron Thin Client (Desktop)

Die Desktop-App lädt die Oberfläche direkt von deinem Server (keine lokale Datenhaltung mehr nötig):

```sh
./start.sh
# oder direkt: MYTODOS_URL=http://127.0.0.1:3000 npm start
```

Beim ersten Start ohne gesetzte Server-URL erscheint [desktop/connect.html](desktop/connect.html), um die Server-Adresse einzutragen (gespeichert in `userData/config.json`, jederzeit unter *Konto → Server-URL ändern* anpassbar).

Ein portables Windows-Paket lässt sich weiterhin bauen:
```sh
./build-win.sh   # erzeugt dist-win/myTODOs-windows.zip
```

---

## MCP-Server (KI-Integration)

[mcp-server.js](mcp-server.js) benötigt keine npm-Abhängigkeiten (nur Node.js >= 18) und spricht per `fetch` + Bearer-Token gegen die zentrale API. Alle Änderungen erscheinen sofort per SSE in offenen Browser- und Electron-Fenstern und werden in der Task-Historie als `<user> (mcp)` protokolliert.

1. In der App unter **Konto** einen API-Token erzeugen (`mtd_...`).
2. In Claude Desktop / Cursor / Orca (`mcp.json`) eintragen:

```json
{
  "mcpServers": {
    "mytodos": {
      "command": "node",
      "args": ["/pfad/zu/mytodos/mcp-server.js"],
      "env": {
        "MYTODOS_API_URL": "https://todos.example.org",
        "MYTODOS_API_TOKEN": "mtd_..."
      }
    }
  }
}
```

### Verfügbare MCP-Tools (21)

| Tool | Zweck |
|---|---|
| `list_tasks` / `get_task` | Aufgaben suchen, filtern & komplett auslesen |
| `create_task` / `update_task` / `delete_task` | Aufgaben anlegen, ändern, löschen |
| `start_work` / `stop_work` | Nach `WORKING ON` schieben / zurück in Herkunftsliste |
| `log_work` / `log_extra` | Stunden auf Task oder „Sonstiges ohne Task“ buchen |
| `add_comment` / `delete_comment` | Kommentare im Aufgaben-Journal verwalten |
| `list_subtasks` / `add_subtask` / `set_subtask` / `delete_subtask` | Unteraufgaben verwalten |
| `list_tags` | Tag-Registry mit Nutzungszähler |
| `list_days` / `get_day` / `set_day_notes` | Tagebuch-Übersicht, Tagesbericht, Notizen |
| `get_task_history` / `restore_task` | Änderungshistorie lesen & Revision / gelöschte Tasks wiederherstellen |

---

## Projektstruktur

```text
myTODOs/
├─ server/
│  ├─ db/
│  │  ├─ client.js       ← pg.Pool (Produktion) / PGlite-Fallback (lokaler Test)
│  │  ├─ migrator.js     ← Versionierte SQL-Migrationen (schema_migrations)
│  │  └─ migrations/     ← 001_init … 005_theme_unset (Schema + User-Preferences)
│  ├─ repositories/      ← SQL-Zugriff: user, task, subtask, comment, diary, tag, history, attachment
│  ├─ routes/            ← HTTP-Routen: auth, state, task, history, diary, tag, attachment
│  ├─ services/
│  │  ├─ history-service.js ← Diff/Coalescing-Regeln (pure, ohne DB)
│  │  └─ sse-hub.js      ← Server-Sent Events pro user_id
│  ├─ auth/              ← password.js, session.js, middleware.js, rate-limit.js
│  ├─ auth.js            ← Fassade für Abwärtskompatibilität
│  ├─ domain.js          ← LISTS, normTags, clampHours, clampPriority, IDs
│  ├─ errors.js          ← HttpError + stabile API-Fehlercodes
│  ├─ http.js            ← JSON-Antworten, Body-Parsing, Security-Header
│  ├─ router.js          ← Static-Serving aus public/ (MIME, ETag, Traversal-Schutz)
│  ├─ sse.js             ← Fassade auf services/sse-hub.js
│  ├─ store.js           ← Store-Fassade (komponiert Repositories)
│  ├─ app.js             ← HTTP-Server, Middleware, Route-Dispatch
│  └─ index.js           ← Server-Einstiegspunkt
├─ scripts/
│  ├─ create-user.js     ← CLI zum Benutzer- & Token-Anlegen
│  └─ migrate-json-to-pg.js ← Idempotenter Import von data.json + attachments
├─ tests/                ← Unit-, API-/MCP-/Migrations- und Playwright-E2E-Tests
├─ deploy/
│  └─ traefik-dynamic.example.yml
├─ Containerfile         ← Node 22 Alpine Image (Non-Root)
├─ podman-compose.yml    ← Postgres 17 + myTODOs App (127.0.0.1:3000)
├─ .env.example
├─ start-server.sh       ← Lokaler Testserver ohne Podman
├─ public/
│  ├─ index.html
│  ├─ locales/           ← de.js / en.js (gettext-style Übersetzungen)
│  ├─ js/main.js         ← ES-Modul-Entry: Bootstrap, App-State, Verdrahtung
│  ├─ js/core/           ← api, i18n, icons, format, dates, history-diff, sort, state, prefs, task-store
│  ├─ js/components/     ← sidebar, filter-bar, task-row, drag-drop, drag-state, tooltip,
│  │                       tag-editor, rich-editor, modals, account
│  ├─ js/views/          ← list, overview, task-overlay, day, diary, week, tags
│  └─ styles/            ← main.css + @layer-Partials (tokens/base/layout/components/views/overlays)
├─ desktop/              ← Electron Thin Client (main, ipc, window, config, preload, connect)
├─ mcp/                  ← MCP-Server (client, tools, JSON-RPC/stdio)
├─ main.js              ← Thin Wrapper (Abwärtskompatibilität)
└─ mcp-server.js         ← MCP-Einstiegspunkt (Abwärtskompatibilität)
```
