# Block-Editor auf kanonischem Dokumentformat

Status: ENTWURF / ZURÜCKGESTELLT (2026-12-18) — Editor folgt erst, wenn der Format-Schmerz real ist (nach Doku im Fluss & Dokumentformat).
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 2 („Alles ist auffindbar, mit Quelle“) wahr (blockgenaue Zitate/Anker) – zurückgestellt bis realer Format-Schmerz.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H1/H2; Editor erst bei realem Format-Schmerz; Guardrail 1, Build-vs-buy).
Abhängigkeit: [Kanonisches Dokumentformat, Suche & MCP](2026-12-18-document-format-search-mcp-knowledge.md)
(Phase B: AST, Konverter, `content_doc`, Revision), Policy-Ticket.

## Problem

- Der bestehende `rich-editor` arbeitet auf HTML; stabile Block-IDs, saubere
  Blockoperationen, Export/AI-Zitate und spätere Kollaboration fehlen.
- HTML als UI-Eingabe erzeugt fragile Markup-Diffs und erschwert Callouts,
  Tabellen, Code/Toggle und blockgenaue Kommentare.
- Ein neuer Editor ohne das kanonische Format würde zwei Wahrheiten schaffen.

## Ziel

Migration der Projektseiten-UI auf einen blockbasierten Editor, der
ausschließlich den kanonischen Block-AST liest/schreibt und daraus HTML
ableitet; Legacy-HTML bleibt lesbar und wird kontrolliert konvertiert.

## Entscheidungen (Vorschlag)

1. **Eine Wahrheit:** Editor-State ist der Block-AST (`content_doc`) mit
   stabilen Block-IDs; HTML/Markdown/Plaintext bleiben Ableitungen des Servers.
   Kein paralleles HTML-Speichern außer der Kompatibilitätsrendering.
2. **Blocktypen initial:** Paragraph, Heading 1–3, un-/geordnete Liste,
   Checkliste, Quote, Code (Sprache), Divider, Image (Attachment),
   Callout (info/warn/decision) als neue AST-Erweiterung; Tabellen/Toggle
   optional Phase 2.
3. **Inline-Marks:** bold/italic/underline/strike/code/link/linebreak; Links
   über Link-Service/Objekte, Bilder über Projekt-Attachments.
4. **Block-IDs unveränderlich** über Bearbeitung, Copy/Paste, Undo/Redo,
   Split/Merge; neue Blöcke erhalten neue IDs. Server validiert weiter.
5. **Editor-Implementierung:** schlanker blockbasierter contenteditable-Editor
   oder gepflegte Block-Editor-Bibliothek hinter eigener AST-Adapter-Schicht
   (Spike). Kein proprietäres Cloud-Format; Bundle-Größe/Offline/Electron
   berücksichtigen.
6. **Legacy-Konvertierung:** HTML-Seiten bleiben unverändert, bis Nutzer sie
   bearbeitet; beim ersten Speichern wird `htmlToDoc` mit Warnung/Verlust-
   Hinweis angewandt (nur bei owner/editor). Kein Massen-Rewrite.
7. **Speichern:** Autosave sendet `doc` + `expectedRevision`; 409-Konflikt zeigt
   Dialog („Neu laden/Überschreiben/Änderungen kopieren“), kein stilles
   Überschreiben. Flush wie heute bei Seitenwechsel/Close.
8. **Bilder/Paste/Drop:** vorhandene Bild-Upload-/Größenlogik beibehalten,
   aber AST-Attribute (`attachmentId/src/width/alt`) statt freiem `<img>`.
9. **Read-only:** Viewer bekommen gerendertes HTML aus AST, keine Editier-UI.

## UI

- Toolbar/Block-Menü: Textblöcke, Überschriften, Listen, Checkliste, Zitat,
  Code, Callout, Bild, Trenner; Slash-Kommando `/` optional.
- Drag-Handle zum Blockverschieben, Tastaturkürzel (Enter split, Backspace am
  Anfang merge, Tab/Shift+Tab für Listen), Undo/Redo.
- Blockgenaue URL-Anker (`data-block-id`) für Routing/Backlinks/Kommentare;
  Kopieren/Teilen von Block-Links.
- Sichtbarer Konflikt-/Speicherstatus; keine Doppelspeicherung mit Legacy-Editor
  auf derselben Seite.

## Tests

- Unit Konverter/Editor-Adapter: Markdown-/HTML-Roundtrip, Marks, Listen,
  Checklisten, Code, Callout, Bilder, Tabellen (falls Phase 2); IDs bleiben
  stabil; ungültige/duplizierte IDs werden repariert.
- API: `doc` speichern → `content`/Markdown/Plaintext abgeleitet; Revision-
  konflikt; Legacy-HTML-Update bleibt kompatibel; Rechte owner/editor/viewer.
- E2E: Seite bearbeiten/speichern/reload; Block verschieben/splitten/mergen;
  Liste/Checkliste/Code/Callout; Bild einfügen/größe; Konflikt-Dialog;
  Keyboard-only; bestehende Seiten-Rich-Text-Tests entsprechend abgelöst.
- Migration: Bestandsseiten bleiben sichtbar; kein Datenverlust im Adapter-Spike
  (Fixture-Sammlung).

## Nicht-Ziele

- Echtzeit-Kollaboration/CRDT (eigenes H2-Ticket).
- Vollständige Notion-Datenbanken/Synced Blocks.
- Ersetzen des Editors in Aufgaben-Notizen/Tagesnotizen in diesem Schritt.
- KI-Autovervollständigung.

## Akzeptanzkriterien

- [ ] Projektseiten-Editor arbeitet blockbasiert auf dem kanonischen Format.
- [ ] Block-IDs bleiben durch Bearbeitung/Undo/Copy stabil.
- [ ] Legacy-HTML-Seiten bleiben ohne Datenverlust lesbar und konvertierbar.
- [ ] Konflikte werden sichtbar behandelt, Bilder/Attachments funktionieren.
- [ ] Export/AI/Suche können auf stabile Blöcke verweisen.
