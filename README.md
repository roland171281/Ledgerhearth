# myTODOs

Lokale GTD-Todo-App (Prototyp) für Windows & Linux — Electron, ohne Cloud, ohne Build-Step.

## Listen (GTD)

- **INBOX** – schnell alles reinwerfen
- **BACKLOG** – Aufgaben zum Sortieren/Planen
- **WAITING** – wartet auf jemanden (`Warte auf`-Feld)
- **DIARY** – pro Tag gespeichert, was erledigt/angelegt wurde + Tagesnotizen ("MyDay")

## Features

- Schnellerfassung per Enter in jeder Liste
- Klick auf Aufgabe → eigene Seite mit Rich-Text-Editor (Fett/Kursiv, Listen, **Checklisten**, Überschriften)
- **Bilder einfügen**: Strg+V (auch Screenshots direkt aus der Zwischenablage), Drag&Drop oder 🖼-Button
- Diary: Tagesseiten mit Automatik-Übersicht (erledigt/angelegt mit Uhrzeit), Notizen pro Tag, Blättern mit ‹ ›
- Alles lokal: `data/data.json` + Bilder in `data/attachments/` (mit Syncthing/Nextcloud syncbar)

## Starten (Linux/Windows)

```bash
npm install
npm start
```

Voraussetzung: Node.js (https://nodejs.org).

## KI-Anbindung (MCP-Server)

`mcp-server.js` ist ein stdio-MCP-Server (keine Abhängigkeiten), über den KI-Agents dieselben Daten nutzen.

Tools: `list_tasks`, `get_task`, `create_task`, `update_task`, `delete_task`, `start_work`, `stop_work`, `log_work`, `list_days`, `get_day`, `set_day_notes`.

Einbindung z.B. in Claude Desktop (`claude_desktop_config.json`) oder andere MCP-Clients:

```json
{
  "mcpServers": {
    "mytodos": {
      "command": "node",
      "args": ["/pfad/zu/myTODOs/mcp-server.js"]
    }
  }
}
```

Windows: `"args": ["C:\\pfad\\zu\\myTODOs\\mcp-server.js"]`.

Die App beobachtet `data/data.json` und übernimmt Änderungen des MCP-Servers (oder manueller Bearbeitungen) sofort in der Oberfläche. Notizen sind HTML (`<p>`, `<ul><li>`, `<b>` …).

## Struktur

```
main.js       Electron-Hauptprozess (Fenster)
ipc.js        IPC-Handler: Daten speichern/laden, Bilder, appimg://-Protocol
preload.js    Brücke Renderer ↔ Hauptprozess
index.html    Grundgerüst
style.css     Styling
app.js        komplette App-Logik (Renderer)
test-shot.js  Test: Demo-Daten + Screenshots aller Views
mcp-server.js MCP-Server für KI-Anbindung (stdio, abhängigkeitsfrei)
data/         Nutzdaten (nicht in git)
```

## Geplant

- Globale Schnellerfassung (Hotkey), Suche, Tags, Wiedervorlage, Markdown-Export
