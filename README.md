# myTODOs

**Eine lokale GTD-To-do-App für Windows & Linux** — mit Tagebuch, Zeiterfassung, Unteraufgaben, Tag-Verwaltung und einem MCP-Server, über den eine KI (Claude, Cursor, …) deine Aufgaben direkt lesen und steuern kann.

> 📍 100 % lokal · keine Cloud · kein Account · Daten in einem einzigen Ordner, daher jederzeit syncbar (z. B. Syncthing, git, USB)

---

## Das Prinzip

myTODOs folgt **Getting Things Done (GTD)**: Alles landet erst in der **INBOX**, wird dort geklärt und wandert dann dorthin, wo es hingehört —

| Liste | Bedeutung |
|---|---|
| 📥 **INBOX** | Sammelbecken — hier muss nichts fertig gedacht sein |
| 🔥 **WORKING ON** | Worauf du *jetzt* arbeitest (ideal: nur 1 Aufgabe) |
| 🗂️ **BACKLOG** | Konkrete Vorhaben, die warten |
| ⏳ **WAITING** | Bei anderen, mit „wartet auf: …" |
| ✅ **DONE** | Erledigt — inkl. Zeitpunkt (rückdatierbar) |
| 📋 **OVERVIEW** | Kanban-Board über alle offenen Listen |
| 🏷️ **TAGS** | Tag-Verwaltung (umbenennen, zusammenführen, löschen) |
| 📅 **Tagebuch** | Was wurde wann gemacht — Stunden + Kommentare pro Tag |

![myTODOs – Inbox mit Sidebar](docs/screenshots/inbox-sidebar.png)

---

## Funktionen

### Aufgaben
- **Schnellerfassen** direkt in der Liste (Enter) oder über „＋ Neue Aufgabe" — neue Aufgaben landen **im Bereich, in dem du gerade stehst**
- **Schwebendes Overlay** statt Seitenwechsel: Aufgabe öffnen, bearbeiten, schließen (Esc) — der Kontext bleibt stehen
- Detailfelder: Liste, Priorität (1–10), Tags, Fälligkeit, „Warte auf" (bei WAITING)
- **Erledigt** oben rechts: großes Häkchen + **Datumsauswahl** (rückdatierbar — zählt für den richtigen Tag im Tagebuch)
- Rich-Text-Beschreibung: Fett/Kursiv/Unterstrichen, Listen, **Checklisten**, H2, **Links** (öffnen extern im Browser), **Bilder** (Strg+V, Drag&Drop oder Datei)

### Unteraufgaben
- „＋ Unteraufgabe" aktiviert die **linke Leiste** im Overlay: **Übersicht** + Unteraufgaben mit eigenen Häkchen (unabhängig von der Hauptaufgabe)
- Jede Unteraufgabe hat **eigenen Titel + eigene Rich-Text-Notiz**
- **Drag & Drop** zum Umsortieren (blaue Einfügelinie), Enter-Tastenfluss beim Anlegen
- Fortschritts-Badge (`☐ 1/3`) an der Aufgabe in Listen, Kanban und Tagebuch
- Unteraufgaben sind **keine echten Listen-Tasks** — bewusst eine Ebene, kein Ballast

### Kommentare (Journal)
- Pro Aufgabe, **getrennt von der Beschreibung**, mit Datum/Uhrzeit
- Immer sichtbar am unteren Rand des Overlays — auch bei ausgewählter Unteraufgabe
- Im Tagebuch: **Quick-Add direkt an der gearbeiteten Zeile** (💬-Symbol), gefiltert auf den gewählten Tag
- KI-Kommentare via MCP (`add_comment`) landen am selben Ort

### Zeit & Tagebuch
- Pro Tag: **AUFGABEN** (Stunden pro Aufgabe, Mausrad = ±0,5 h) und **🌐 Sonstiges (ohne Task)** für alles, das keine Aufgabe ist — SCRUM Retro, Meetings, Support
- Notizen zum Tag (Rich-Text), „Erledigt an diesem Tag" mit Zeitstempeln
- Sidebar-Tagesliste mit Sofort-Statistik: `MO 23.11. · 2hrs / 3tks` — morgen inklusive (Vorausplanen), heute blau markiert
- Alle Summen laufen automatisch zusammen: Task-Stunden + Sonstiges = Tagessumme

### Tags
- **Chip-Eingabe mit Vorschlags-Dropdown** im Overlay: Häufigkeit, case-insensitive, Tastatur (↑/↓, Enter, Tab, Komma, Esc), Schutz vor versehentlichen Doubletten
- **TAGS-Ansicht** (Sidebar ganz unten): Filter, Zähler, **Umbenennen** (auf vorhandenen Namen = zusammenführen), **Löschen** mit Bestätigung, Aufgaben pro Tag aufklappbar
- Tag-**Registry**: Tags bleiben bestehen, auch wenn keine Aufgabe sie mehr verwendet

### Bedienung
- **Manuelles Maus-Drag & Drop** (robust unter Wayland/X11): Aufgaben zwischen Listen, Kanban-Spalten und Sidebar ziehen; Unteraufgaben in der Leiste umsortieren
- **Textfilter** in jeder Liste (case-insensitive, durchsucht Titel/Tags/„Warte auf"/Notizen) + Tag-Filter-Chips
- **Darkmode** (Sidebar-Button), konsistent über alle Oberflächen
- Esc-Treppe im Overlay: erst zurück von Unteraufgabe → dann schließen

---

## Schnellstart

```sh
./start.sh          # Linux (startet die gebundelte Electron-Binary, kein npm nötig)
```

Einmalige Installation, falls Electron fehlt:
```sh
~/.local/share/pi-node/current/bin/npm install
```

**Windows:** `npm install && npm start` (Node.js erforderlich) — oder **ohne alles installieren**: siehe nächster Abschnitt.

## Windows zum Testen geben (Packpaket)

Für Freunde auf Windows 11 gibt es ein fertiges Paket: **`dist-win/myTODOs-windows.zip`** (~110 MB).

1. ZIP herunterladen und **entpacken** (Rechtsklick → „Alle extrahieren“)
2. **`start.cmd` doppelklicken** — fertig. Kein Node, keine Installation, keine Admin-Rechte
3. Testdaten liegen im Ordner `data/` neben der App — Ordner löschen = Test zurücksetzen; der ganze Ordner läuft auch vom **USB-Stick**

Das Paket selbst bauen (auf dem Linux-Entwicklerrechner):

```sh
./build-win.sh     # lädt Electron 33 win32/x64 und packt dist-win/myTODOs-windows.zip
```

Der Freund kann optional auch den MCP-Server nutzen (`mcp-server.js` ist im Paket, benötigt aber Node auf seinem Rechner) — zum reinen Ausprobieren der App reicht start.cmd.

---

## MCP-Server (KI-Integration)

myTODOs bringt einen eigenen **MCP-Server** (`mcp-server.js`, reines Node, keine Abhängigkeiten) mit. Damit kann eine KI deine Aufgaben lesen, anlegen, umsortieren, Arbeit loggen und Kommentare schreiben — **dieselbe Datei wie die GUI**, Änderungen erscheinen live (File-Watcher).

Konfiguration (z. B. Claude Desktop / Cursor):

```json
{
  "mcpServers": {
    "mytodos": {
      "command": "node",
      "args": ["/pfad/zu/mytodos/mcp-server.js"]
    }
  }
}
```

### Tools

| Tool | Zweck |
|---|---|
| `list_tasks` | Aufgaben listen (Filter: Liste, Tag, Suche, done) — inkl. Unteraufgaben-Fortschritt |
| `get_task` | Eine Aufgabe komplett (Notiz, Tags, Unteraufgaben, Kommentare, Stunden) |
| `create_task` | Anlegen (Titel, Liste, Tags, Priorität, Notiz, Fälligkeit, Warte-auf) |
| `update_task` | Ändern (nur übergebene Felder), done=true setzt Erledigt-Zeitstempel |
| `delete_task` | Löschen |
| `start_work` / `stop_work` | Nach WORKING ON / zurück (Herkunft wird gemerkt) |
| `log_work` | Stunden auf Aufgabe + Tag buchen |
| `log_extra` | Arbeit **ohne Task** erfassen (z. B. „SCRUM RETRO, 1 h") |
| `add_comment` / `delete_comment` | Kommentare (mit Datum/Uhrzeit) |
| `list_subtasks` / `add_subtask` / `set_subtask` / `delete_subtask` | Unteraufgaben verwalten |
| `list_tags` | Tag-Registry mit Nutzungszähler (auch ungenutzte) |
| `list_days` / `get_day` / `set_day_notes` | Tagebuch: Tagesliste mit Summen, Tagesbericht, Notizen |

Beispiel-Dialog: *„Leg eine Aufgabe ‚Herbert checken' an mit den Unteraufgaben Zerlegen checken, Antrieb bestellen, Testen"* — fertig.

---

## Daten & Sync

```
myTODOs/
├─ data/
│  ├─ data.json          ← alles: Aufgaben, Tage, Tagebuch, Tag-Registry
│  └─ attachments/       ← eingefügte Bilder (appimg://-Protokoll)
├─ main.js               ← Electron-Hauptprozess (Fenster, externe Links)
├─ preload.js            ← sichere Brücke Renderer ↔ Main
├─ ipc.js                ← Datei-Zugriff, Appimg-Protokoll, File-Watcher
├─ app.js                ← komplette UI-Logik (Vanilla JS, kein Build)
├─ style.css             ← Themes über CSS-Variablen (hell/dunkel)
├─ index.html
└─ mcp-server.js         ← MCP-Server über stdio
```

- **Ein JSON, ein Ordner** = trivial zu sichern und zu synchronisieren (Syncthing, git, NAS). Keine Datenbank, kein Server.
- Atomare Writes (tmp + rename) und Live-Reload bei externen Änderungen.
- Bilder werden lokal unter `data/attachments/` gespeichert — Notizen bleiben portabel.

---

## Philosophie

- **Kein Build-Schritt, keine Frameworks** — Vanilla JS, direkt lesbar und änderbar
- **Ein Overlay statt Seitennavigation** — Fluss statt Klickstrecke
- **GTD statt Gadget** — Listen sind strikt, das Tagebuch ist der ehrliche Journal
- **KI-freundlich** — der MCP-Server macht die App zum Werkzeug deines Agenten, nicht umgekehrt
