# Dokument-Import & -Export (Markdown/JSON)

Status: ENTWURF (2026-12-18) — Phase 1 (H1): Export zuerst; Import/Sync folgen später.
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 1 („Nichts geht verloren“) und Datenportabilität wahr – Export zuerst.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H1; Export zuerst, Import später, Datenportabilität).
Abhängigkeit: [Kanonisches Dokumentformat](2026-12-18-document-format-search-mcp-knowledge.md),
[Doku im Fluss](2026-12-18-docs-in-flow.md) (optional Hierarchie),
Policy-Ticket.

## Scope-Anpassung (Vision 2026-12-18)

Phase 1 (H1) liefert **Export zuerst** (Einzelseite/Projekt als Markdown/JSON),
weil er sofort Vertrauen und Datenportabilität schafft und auf dem
Dokument-Service aufsetzt. Import (Markdown/ZIP) folgt, sobald Capture, Suche
und Doku im Fluss stabil sind; Sync-/Replace-Modi sind H2. Die Abschnitte
unten beschreiben den vollen Umfang; Import ist als spätere Phase zu lesen.

## Problem

- Projektseiten sind nur über die eigene UI erreichbar; es gibt keinen
  verlässlichen Export und keinen Import bestehender Markdown-Dokumentation
  (z. B. Obsidian/Doku-Ordner).
- Ein Vendor-Lock-in widerspricht der Vision (Dokumentformat, MCP, Wechselbarkeit
  von Editoren/Tools); Backups sind nur komplette DB-Dumps.
- Externe AI-/CLI-Tools brauchen ein portables Format, ohne HTML zu parsen.

## Ziel

Verlustarmer Export/Import von Projektseiten als Markdown-Bundle (ZIP) und
kanonisches JSON – deterministisch, größenbegrenzt, berechtigungsgeprüft und
auf dem Dokument-Service basierend.

## Entscheidungen (Vorschlag)

1. **Kanäle:** `renderMarkdown(doc)`/`htmlToDoc`/`markdownToDoc` aus dem
   Dokument-Service; keine zweite Konvertierungslogik.
2. **Exportformate:**
   - Einzelne Seite: `.md` (Titel/AST-Metadaten optional im Frontmatter) oder
     kanonisches `.json`.
   - Projekt-Wiki: `.zip` mit `manifest.json` (Projekt, Seiten-IDs, `parentId`,
     `position`, Home/Pin, Revision, Format, Zeit), `pages/<id>.md` plus
     optional `pages/<id>.json`; relative Links werden auf IDs/Dateien gemappt.
3. **Import:** `.md` oder `.zip` (Markdown + optional Manifest) als neue Seiten
   oder in bestehendes Projekt; Verzeichnisstruktur → `parent_id` (falls
   Seitenbaum-Ticket umgesetzt), sonst flach mit Titelpfad-Hinweis.
4. **Kollisionen:** Standard „neue Seiten anlegen“ (kein stilles Überschreiben);
   optionaler Modus „ersetzen“ nur mit expliziter Auswahl und `expectedRevision`.
5. **Sicherheit/Robustheit:** Zip-Slip/Path-Traversal verhindern, Größen-/
   Datei-/Seitenlimits, Encoding/UTF-8, ungültige Markdown-Konstrukte sicher
   als Paragraph/Code; Bilder/Attachments nur importieren, wenn ein Attachment-
   Importpfad existiert (sonst als Link/Platzhalter markieren).
6. **Berechtigungen:** Export = Leserecht; Import = Schreibrecht (owner/editor
   gemäß Policy); Audit/Event für Import/Export-Vorgang (Actor, Counts).
7. **Idempotenz/Backfill:** Import erzeugt neue IDs; Manifest-IDs nur als
   Referenz für interne Links; optional später Sync-Modus (nicht Phase 1).
8. **Kein PDF in Phase 1** (Browser-Print/PDF als späteres Komfort-Ticket);
   Fokus auf Markdown/JSON/HTML-Rendering.

## API

- `GET /api/project-pages/:id/export?format=md|json|html`
- `GET /api/projects/:id/export?format=zip` (Streaming, Manifest)
- `POST /api/projects/:id/import` (multipart/JSON Upload, `mode=create|replace`,
  optional `parentId`) → Ergebnisbericht (angelegte Seiten, Warnungen, Fehler)
- Optional `POST /api/project-pages/:id/import` für Einzeldatei.
- MCP kann `renderMarkdown`/JSON über bestehende `get_page` nutzen; Import-
  Tools später, keine Duplizierung.

## UI

- Projekt-Menü (owner/editor): „Exportieren“ (Markdown-ZIP, JSON), „Importieren“
  (Datei/ ZIP, Modus, Zielordner).
- Seiten-Menü: „Als Markdown kopieren/herunterladen“, „Als JSON exportieren“.
- Import-Dialog mit Fortschritt/Ergebnis, Warnungen (z. B. nicht unterstützte
  Blöcke, Bilder), keine stillen Fehler.
- Viewer nur Export, keine Import-Aktionen.

## Tests

- Konverter-Roundtrips (Doc → Markdown → Doc, Doc → JSON → Doc), stabile IDs
  bei Export/Import nicht erforderlich, aber Struktur/Marks/Listen/Code/
  Checklists/Bilder-Referenzen erhalten.
- Zip-Sicherheit: Path-Traversal, Größenlimits, kaputte Zips, doppelte Dateien.
- API: Export-Rechte, Manifest korrekt (Parent/Position/Home), Import create/
  replace, Fehlerberichte; keine `projects.description`-Nebenwirkungen.
- Events/Audit beim Import; Rechte 403/404.
- E2E: Export herunterladen, Import erzeugt Seiten sichtbar/lesbar; Warnungen
  im Dialog; Viewer-Rechte.

## Nicht-Ziele

- Bidirektionaler Live-Sync mit Obsidian/Git.
- PDF-Layout/Print-Design (später).
- Import großer Binär-/Office-Dokumente (DOCX/PDF-Extraktion).
- Konfliktfreie Re-Import-Merges in Phase 1.

## Akzeptanzkriterien

- [ ] Projekt und Einzelseite sind als Markdown/JSON exportierbar.
- [ ] Markdown/ZIP-Import legt Seiten verlustarm und sicher an.
- [ ] Rechte, Limits und Fehlerberichte sind serverseitig durchgesetzt.
- [ ] Keine zweite Dokument-Konvertierungslogik außerhalb des Dokumentservices.
