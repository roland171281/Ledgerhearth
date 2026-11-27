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

## Struktur

```
main.js       Electron-Hauptprozess (Fenster)
ipc.js        IPC-Handler: Daten speichern/laden, Bilder, appimg://-Protocol
preload.js    Brücke Renderer ↔ Hauptprozess
index.html    Grundgerüst
style.css     Styling
app.js        komplette App-Logik (Renderer)
test-shot.js  Test: Demo-Daten + Screenshots aller Views
data/         Nutzdaten (nicht in git)
```

## Geplant

- Globale Schnellerfassung (Hotkey), Suche, Tags, Wiedervorlage, Markdown-Export
