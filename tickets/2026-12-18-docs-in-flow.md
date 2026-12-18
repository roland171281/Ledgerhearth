# Doku im Fluss: Projekt-Home, Seitenstruktur, Authoring & sichtbare Historie

Status: ENTWURF (2026-12-18) — noch nicht entschieden/umgesetzt (H0/H1).
Teil der Vision: [docs/vision.md](../docs/vision.md) (H0 „Vertrauen beweisen“,
H1 „Kontext fließen lassen“).
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 1 („Nichts geht
verloren“), 2 („Alles ist auffindbar, mit Quelle“) und 3 („Nichts geschieht
ohne dich“) wahr.
Abhängigkeit: [Projektseiten-Ticket 015](2026-12-17-project-pages.md),
[Workspace- & Policy-Grundlage](2026-12-18-workspace-policy-foundation.md)
(Schreibrechte owner + editor), [Capture-Inbox](2026-12-18-capture-inbox.md)
(„Als Seite“-Promotion).

Zusammenführung der früheren Entwürfe `project-docs-authoring-basics`,
`project-docs-structure-home` und `doc-history-restore` zu einem Fluss. Der
Block-Editor auf kanonischem Format (`block-editor-canonical-docs`) folgt erst,
wenn der Format-Schmerz real ist; Echtzeit-Kollaboration bleibt H2.

## Problem

- Projektseiten sind eine flache Liste: bei größeren Projekten fehlen Struktur
  (Bereiche/Unterseiten, Breadcrumbs) und ein klarer Einstieg („Home“).
- Seiten lassen sich anlegen/umbenennen/löschen, aber nicht sortieren,
  duplizieren oder komfortabel filtern; die vorhandene Reorder-API ist ungenutzt.
- Versehentliches Löschen ist sofort endgültig; Nutzer sehen nicht, wer eine
  Seite zuletzt geändert hat.
- Änderungen sind nicht nachvollziehbar oder wiederherstellbar
  (`project_history` speichert bewusst keine Inhalte). Bei versehentlichem
  Überschreiben oder parallelen Bearbeitern gibt es keinen Rückweg.
- Zusammen erzeugt das Reibung beim täglichen Pflegen – die Doku soll leicht
  bleiben, nicht zur Zeremonie werden.

## Ziel

Ein einfacher, optionaler Seitenbaum mit Projekt-Home, leichten
Authoring-Aktionen, Soft-Delete/Undo und sichtbarer Inhaltshistorie – sofort
spürbar, kompatibel mit flachen Bestandsprojekten, ohne neues Editor-Format
vorauszusetzen. Jede Stufe ist allein nutzbar und policy-konform.

## Entscheidungen (Vorschlag)

### Struktur & Navigation
1. **`project_pages.parent_id`** nullable self-reference (Soft-Delete-
   kompatibel; NULL = oberste Ebene). Bestandsseiten bleiben NULL, keine
   sichtbare Änderung. Tiefenlimit (z. B. 5) und Zyklenschutz serverseitig;
   Parent muss zur selben `project_id` gehören (sonst 400/422).
2. **Projekt-Home:** `projects.home_page_id` nullable FK auf eine Seite desselben
   Projekts. Fallback ohne Home: erste oberste Seite/Index. „Als Home festlegen“
   gemäß Policy (Vorschlag: owner/editor).
3. **Pin/Favoriten:** `project_pages.pinned_at`/`pinned_by` (nullable), oben in
   der Leiste getrennt von der Hierarchie; Team-Pin mit Actor, persönliche
   Favoriten später.
4. **Breadcrumbs** aus der Parent-Kette; Titeländerungen brechen nichts (IDs).
5. **Löschen:** Unterseiten werden nicht automatisch gelöscht; `parent_id` der
   Kinder wird NULL oder auf den Parent des Gelöschten gehoben – Kinder bleiben
   sichtbar.
6. **Flache Kompatibilität:** Projekte ohne Baum/Home/Pin sehen aus wie heute.

### Authoring & Verlässlichkeit
7. **Reorder-UI** nutzt die vorhandene `PATCH /api/projects/:id/pages/order`:
   Drag & Drop (Maus + Touch/Pointer) plus Hoch/Runter-Buttons/Alt+Pfeile für
   Tastatur; optimistische Anzeige, Fehler-Rollback.
8. **Duplizieren:** `POST /api/project-pages/:id/duplicate` legt in einer
   Transaktion eine Kopie an (`Titel (Kopie)`, Inhalt/Format/Position direkt
   danach einsortiert, `created_by/updated_by` = Actor). Rechte wie Schreiben
   der Quelle; Größen-/Rate-Limits.
9. **Soft-Delete mit Undo:** `project_pages.deleted_at/deleted_by` (nullable);
   Listen/Reads/State filtern `deleted_at IS NULL`; „Rückgängig“-Toast,
   optional Papierkorb-Liste später; `?purge=1` für endgültiges Löschen.
   Migration additiv; Hard-Delete-Verhalten der API dokumentieren.
10. **Seitenfilter:** Suchfeld in der Seitenleiste (Titel, clientseitig ab ~6
    Seiten), Leerzustand „Keine Seite gefunden“; funktioniert auf flachem oder
    gefiltertem Baum mit Pfad-Kontext.
11. **Metadaten:** „Zuletzt bearbeitet von X · vor Y“ aus `updated_by/updated_at`
    (fehlender Name → neutrale Anzeige), sichtbar in Seite/Leiste.

### Sichtbare Historie (Phase 1 minimal, Phase 2 ausgebaut)
12. **`project_page_revisions`** speichert unveränderliche Snapshots:
    `id`, `page_id`, `revision`, `content_format`, `doc` (JSONB) bzw. HTML-
    Snapshot für Legacy, `title`, `author_type/author_id`, `source`
    (`ui`/`mcp`/`restore`), optional `meta` (z. B. Provenienz bei KI/Agent),
    `created_at`. `revision` entspricht der Seiten-Revision beim Speichern.
13. **Snapshot-Politik:** jede echte Inhaltsänderung erzeugt eine Revision;
    Autosave wird gebündelt und serverseitig per Hash/Diff gegen Leer-Snapshots
    geschützt. **Restore = neue Revision** mit altem Inhalt (Audit bleibt);
    optional `expectedRevision`-Schutz.
14. **Diff:** Phase 1 einfacher Text-/Legacy-HTML-Diff im Client oder kleinem
    Service; phasenweise blockbasierter Diff, sobald das kanonische Dokument-
    format (`document-format-search-mcp-knowledge`) aktiv ist.
15. **Aufbewahrung:** menschliche Revisionen standardmäßig behalten;
    konfigurierbare Retention/Purge für Massen-/Agentenrevisionen gemäß Policy.
16. **Rechte:** Historie lesen = Seitenleserecht; Restore = Schreibrecht
    (owner/editor); Viewer read-only; keine Existenz-Leaks.

## Datenmodell (Vorschlag, Migration bei Umsetzung)

```sql
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS parent_id TEXT REFERENCES project_pages(id) ON DELETE SET NULL;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS pinned_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS deleted_by TEXT REFERENCES users(id) ON DELETE SET NULL;
-- revision, content_format und content_doc kommen aus Migration 017
-- (document-format-search-mcp-knowledge); hier nicht erneut definieren.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS home_page_id TEXT REFERENCES project_pages(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS project_page_revisions (
  id             TEXT PRIMARY KEY,
  page_id        TEXT NOT NULL REFERENCES project_pages(id) ON DELETE CASCADE,
  revision       INTEGER NOT NULL,
  content_format TEXT NOT NULL DEFAULT 'html',
  doc            JSONB,
  content        TEXT,
  title          TEXT NOT NULL,
  author_type    TEXT NOT NULL DEFAULT 'user'
                 CHECK (author_type IN ('user','agent','system')),
  author_id      TEXT,
  source         TEXT NOT NULL DEFAULT 'ui',
  meta           JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (page_id, revision)
);
CREATE INDEX IF NOT EXISTS page_revisions_page_idx
  ON project_page_revisions (page_id, revision DESC);
CREATE INDEX IF NOT EXISTS project_pages_parent_idx
  ON project_pages (project_id, parent_id, position, id)
  WHERE deleted_at IS NULL;
```

Hinweise: Migrationsnummer bei Umsetzung final; FK-Zyklen `projects ↔ pages`
über nullable/Update-Pfad sauber behandeln; Revisionen nur bei inhaltlicher
Änderung, Größenlimits pro Snapshot.

## API

- `PATCH /api/project-pages/:id`: akzeptiert `parentId` (nullable), `pinned`,
  Titel/Inhalt (bestehend), `expectedRevision`; validiert Zyklus/Tiefe/Projekt.
- `PATCH /api/projects/:id`: akzeptiert `homePageId` (Policy); Liste/State
  liefert `parentId`, `pinnedAt`, `pinnedBy`, `updatedBy`, `updatedAt`.
- `PATCH /api/projects/:id/pages/order`: optional `parentId` je Eintrag,
  Transaktion ohne Duplikate/Positionkollisionen.
- `POST /api/project-pages/:id/duplicate`
- `DELETE /api/project-pages/:id` → Soft-Delete; `POST .../restore` (oder
  bestehender Undo-Pfad) → sichtbar; `?purge=1` endgültig (owner/editor).
- `GET /api/project-pages/:id/revisions?limit=&cursor=` → Metadatenliste;
  `GET .../revisions/:revision` → Stand; `POST .../revisions/:revision/restore`
  (optional `expectedRevision`) → neue Revision + Event.
- `GET /api/projects/:id/context` priorisiert Home/Pin/letzte Änderungen.
- MCP: Schreib-Tools erzeugen Revisionen mit Actor `mcp`; `get_page` optional
  mit `revision` lesen (Phase 2); bestehende Tools bleiben kompatibel.

## UI

- Einklappbarer Seitenbaum in der Leiste (Einrückung, Caret, ARIA/Tastatur;
  Drag & Drop inkl. Reparent-Zone); bei flachen Projekten unverändert.
- Breadcrumb über dem Seitentitel; „Als Home festlegen“; Pin-Toggle pro Seite.
- Toolbar/Buttons: Umbenennen, Duplizieren, Löschen (Soft-Delete + Undo-Snackbar),
  Filterfeld; `Alt+↑/↓` verschiebt aktive Seite.
- „Verlauf“-Button im Seitenkopf: Liste mit Actor, relativem Datum, Quelle
  (UI/MCP/Agent), Aktion „Vorschau“, „Diff anzeigen“, „Wiederherstellen“
  (Bestätigung, read-only Vorschau); 409-Konflikt verweist auf Verlauf.
- Viewer sehen keine Schreibaktionen, Historie read-only.

## Tests

- Migration/Upgrade: Bestandsseiten `parent_id/home/pin/deleted_at NULL`,
  Revision 1 initial/lazy; additive Spalten; bestehende Seiten-E2E/API grün.
- Struktur: Parent-Validierung (fremdes Projekt, ID, Self, Zyklus, Tiefe),
  Reparent erhält Position, Home nur gleiches Projekt, Löschen hebt Kinder
  sauber, Pin-Rechte.
- API: Duplicate kopiert Inhalt/Format/Position; Rechte (Viewer 403,
  Nicht-Mitglied 404); Soft-Delete versteckt aus State/Liste; Restore/Undo;
  Purge endgültig; Reorder unverändert; `expectedRevision`-Konflikt 409.
- Historie: echte Inhaltsänderung → genau eine Revision; identische Speicherung
  keine; Restore erzeugt neue Revision mit altem Inhalt; Rechte-Matrix;
  Pagination; Legacy-HTML-Snapshot; Retention/Purge; Actor/Provenienz.
- E2E: Baum auf-/zuklappen, Seite verschieben (Drag + Tastatur), Breadcrumbs,
  Home öffnet Overview, Pin oben, Reload-Persistenz; Duplizieren; Löschen +
  Undo; Filter; Metadaten; Verlauf/Diff/Restore; Viewer read-only; flaches
  Projekt unverändert; Tastatur-only.

## Nicht-Ziele (dieses Ticket)

- Kanonischer Block-Editor/Formatmigration (eigenes Ticket, folgt bei Bedarf).
- Template-/Review-/Konventions-Workflows (eigenes Ticket, leichtgewichtig).
- Echtzeit-Co-Editing/CRDT, Presence (H2).
- Workspace-weite Bäume/Spaces; freie Per-User-Sortierung/Favoriten-Sync.
- Git-artige Branch-/Merge-Workflows, öffentliche Revisionsseiten.
- Papierkorb für Tasks/Projekte.

## Akzeptanzkriterien

- [ ] Projektseiten können optional hierarchisch organisiert und per UI
      reordered/dupliziert werden; flache Projekte verhalten sich identisch.
- [ ] Versehentliches Löschen ist ohne Datenverlust rückgängig machbar.
- [ ] Home/Pin/Breadcrumbs/„zuletzt bearbeitet“ verbessern die Orientierung.
- [ ] Jede relevante Seitenänderung ist als Revision nachvollziehbar und
      wiederherstellbar, ohne Audit zu verlieren.
- [ ] Rechte, Zyklen und fremde Parents werden serverseitig durchgesetzt;
      keine Änderung an `projects.description` oder Einzeltext-Modus.
