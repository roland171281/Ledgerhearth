# Capture-Inbox: Einfangen ohne Reibung

Status: ENTWURF (2026-12-18) — noch nicht entschieden/umgesetzt (H0).
Teil der Vision: [docs/vision.md](../docs/vision.md) (H0 „Vertrauen beweisen“).
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 1 („Nichts geht
verloren“) und 2 („Alles ist auffindbar, mit Quelle“) wahr.

## Problem

- Gute Gedanken entstehen unterwegs, im Chat oder mitten in einer Aufgabe und
  verschwinden, weil das Anlegen einer Seite/Aufgabe zu viele Entscheidungen
  verlangt (Wo gehört das hin? Welcher Typ? Welche Struktur?).
- Es gibt keinen zentralen, schnellen Eingang: Aufgaben, Notizen und Seiten
  sind getrennte Wege mit unterschiedlichen Formularen.
- Ohne Capture-Pfad bleibt die Vision beim Dokumentieren; Wissen entsteht nur,
  wenn jemand Zeit für Pflege hat.
- Ein neuer „Inbox“-Datentopf darf nicht zu einem zweiten Friedhof werden;
  Capture muss leicht zu leeren und in bestehende Objekte überführbar sein.

## Ziel

Ein reibungsarmer **Capture-Pfad** (UI „Eingang“, intern `captures`):
ein Gedanke, Link, Zitat oder eine Aufgabe landet in Sekunden sicher im
Eingang – optional einem Projekt zugeordnet, ohne Pflichtfelder. Später wird
daraus per Promotion eine Aufgabe, Seite, Kommentar oder ein Projekt-Note –
mit sichtbarer Herkunft und ohne doppelte Wahrheiten.

## Entscheidungen (Vorschlag)

1. **Ein Eingang, kein neuer Typenzoo.** `captures` speichert Rohmaterial:
   `kind` = `note|link|quote|task`, `body` (Plaintext/Markdown), optional
   `title`, `project_id`, `source` (`ui|shortcut|share|api|mcp|...`).
   Keine Pflichtfelder außer nicht-leerem Inhalt.
2. **Schnell erfassen:** Globaler Shortcut (z. B. `Alt+Shift+Space` bzw.
   plattformüblich) öffnet eine Capture-Leiste von jeder Ansicht aus; `Enter`
   speichert. Projektauswahl optional per Tippen/letztes Projekt, sonst
   „ohne Projekt“ (bleibt persönlich, bis zugeordnet).
3. **Link-Erkennung:** Eingefügte URLs werden als `link` erkannt; Titel/Favicon
   optional nachgeladen (keine Pflicht, keine blockierenden externen Calls).
4. **Sicherheit gegen Verlust:** Lokaler Entwurf/Retry bei Offline oder
   Serverfehler; optimistische Anzeige mit Sync-Status; nichts geht still
   verloren. Eingang ist durchsuchbar/filterbar.
5. **Aufräumen im Fluss:** Liste zeigt offene Captures, Filter nach Projekt/
   Typ; Aktionen: „Als Aufgabe“, „Als Seite“, „Als Kommentar“ (nur mit
   Zielobjekt), „Zu Projekt hinzufügen“, „Archivieren“, „Löschen“ (Soft-Delete,
   Undo). Keine Massen-Abarbeitungs-Zeremonie nötig.
6. **Promotion = echte Objekterstellung:** `POST /api/captures/:id/promote`
   erzeugt das Zielobjekt über den normalen Service (Policy/Rechte, Revision,
   Event) und markiert die Capture als `promoted` mit `promoted_type/id`.
   Danach ist das Zielobjekt die kanonische Quelle; der Originaltext bleibt nur
   als auditierter Herkunfts-Snapshot, nicht parallel editierbar. Kein Kopieren
   eines zweiten lebenden Dokuments.
7. **Herkunft:** Promotion verlinkt Capture → Ziel (sofern Link-Service
   vorhanden; sonst Felder `promoted_from_capture_id`), sodass „woher kam
   das?“ sichtbar bleibt. Spätere Such-/KI-Zitate können die Quelle nennen.
8. **Rechte:** Persönliche Captures gehören dem Nutzer (owner-only). Bei
   Projektzuordnung wird die Sichtbarkeit des Projekts beachtet; ein Capture
   mit Projektbezug darf keine fremden Projektinhalte leaken. Promotion prüft
   Schreibrecht am Ziel (owner/editor gemäß Policy; persönliche Tasks eigene).
9. **Kein Auto-Klassifizieren in H0:** Keine KI, die im Hintergrund umschreibt
   oder ablegt. Optional (später) Vorschläge für Projekt/Typ, immer bestätigt.
10. **MCP/API als Oberfläche:** Capture per REST und optional MCP
    (`create_capture`) möglich; Wire-Vokabular neutral (`captures`, nicht
    GTD-spezifisch). Ein „Inbox“-Label ist UI-Sprache.

## Datenmodell (Vorschlag, Migration bei Umsetzung)

```sql
CREATE TABLE IF NOT EXISTS captures (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id   TEXT REFERENCES projects(id) ON DELETE SET NULL,
  kind         TEXT NOT NULL DEFAULT 'note'
               CHECK (kind IN ('note','link','quote','task')),
  title        TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL DEFAULT '',
  url          TEXT NOT NULL DEFAULT '',
  source       TEXT NOT NULL DEFAULT 'ui',
  status       TEXT NOT NULL DEFAULT 'open'
               CHECK (status IN ('open','promoted','archived')),
  promoted_type TEXT,
  promoted_id   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  archived_at  TIMESTAMPTZ,
  deleted_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS captures_user_status_idx
  ON captures (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS captures_project_idx
  ON captures (project_id, created_at DESC) WHERE project_id IS NOT NULL;
```

Hinweise: `title`/`body` begrenzen (Größenlimit, z. B. 20k Zeichen);
`deleted_at` Soft-Delete; `source` nur Whitelist; kein Blob/Attachment-Speicher
in Phase 1 (Bilder/Links als Referenz).

## API / MCP

- `POST /api/captures` `{ body, kind?, title?, url?, projectId? }` → Capture
- `GET /api/captures?status=open&projectId=&kind=&cursor=&limit=`
- `PATCH /api/captures/:id` (Inhalt/Titel/Projekt ändern, solange `open`)
- `POST /api/captures/:id/promote` `{ targetType: 'task'|'project_page'|'comment'|'project_note', targetId?, projectId?, ... }`
  → erzeugt Zielobjekt, liefert es + Capture-Status
- `POST /api/captures/:id/archive|restore`; `DELETE /api/captures/:id` (Soft-Delete)
- Optional MCP: `create_capture`, `list_captures` (gleiche Policy).
- Suchindex: Capture-Text wird in `search_documents` indexiert (oder in der
  bestehenden Suchtabelle mit `type='capture'`), ACL-gefiltert.

## UI

- Globaler Shortcut öffnet Capture-Leiste: mehrzeiliges Textfeld, optionales
  Projekt-Dropdown mit Suche, `Speichern`/`Enter`, `Esc` schließt ohne Verlust
  (Entwurf bleibt).
- Eingang-Ansicht (Sidebar/Ansicht): offene Captures, Filter nach Projekt/Typ,
  relative Zeit, Quell-Chip (Shortcut/Share/MCP); Aktionen pro Capture
  (`Als Aufgabe`, `Als Seite`, `Kommentieren`, `Archivieren`, `Löschen`).
- Promotion-Dialog nur mit nötigen Feldern (z. B. Zielprojekt/Seite); nach
  Erfolg Toast mit Link zum neuen Objekt und „Rückgängig“-Möglichkeit über
  Historie/Soft-Delete.
- Leerzustand mit kurzem Hinweis auf den Shortcut; mobil/PWA: Share-Target/
  `quickAdd`-Pfad (falls vorhanden) nutzt dieselbe API.
- Sichtbarer Sync-/Fehlerstatus bei Offline; keine stillen Fehlschläge.

## Tests

- Migration/Upgrade auf PGlite und PostgreSQL; Bestandsdaten unberührt.
- API: CRUD, Validierung (leerer Inhalt, Größenlimit), Soft-Delete/Restore,
  Projekt-Sichtbarkeit (fremdes Projekt 403/404, kein Leak), Filter/Pagination.
- Promotion: Aufgabe/Seite/Kommentar; Zielobjekt korrekt erstellt, Rechte
  geprüft, Capture `promoted`, Original nicht parallel editierbar; Promotion in
  fremdes Projekt 403; Promotion ohne Schreibrecht 403.
- Offline/Retry: lokaler Entwurf überlebt Reload; fehlgeschlagener POST wird
  erneut versucht/als Fehler sichtbar; kein Doppel-Submit (Idempotenz).
- E2E: Shortcut → tippen → Enter → Capture erscheint; Reload-Persistenz;
  Projektzuordnung; Promotion zu Aufgabe/Seite; Undo/Archivieren; Filter;
  Viewer/Nicht-Mitglied sieht nichts Fremdes; Tastatur-only.
- Suchbarkeit: Capture-Text erscheint in Suche (ACL-gefiltert).

## Nicht-Ziele (dieses Ticket)

- Automatische KI-Klassifikation oder Umformulierung.
- Vollwertiger Inbox-Workflow mit Pflicht-Review, Serien/Regeln oder SLA.
- Attachment-/Bild-Capture in Phase 1 (später).
- Neue Team-/Workspace-Capture-Postfächer (H2); persönlicher Eingang zuerst.
- Ersetzen von Task-Schnellanlage/Quick-Add; Capture ist der übergreifende
  Eingang, bestehende Wege bleiben.

## Akzeptanzkriterien

- [ ] Ein Gedanke/Link lässt sich per Shortcut in < 5 Sekunden speichern.
- [ ] Captures gehen bei Reload/Offline/Fehlern nicht still verloren.
- [ ] Jede offene Capture lässt sich nachvollziehbar in Aufgabe/Seite/Kommentar
      überführen; das Ziel ist danach die einzige lebende Quelle.
- [ ] Herkunft und Promotion sind sichtbar; Rechte werden serverseitig geprüft.
- [ ] Der Eingang bleibt schnell leerbar und wird nicht zum zweiten Wiki.
