# Echtzeit-Kollaboration & Presence

Status: GEPARKT (2026-12-18) — H2; erst wenn Doku, Historie und Block-IDs Stabilität bewiesen haben.
Beitrag zum Vertrauensvertrag: Dieses Ticket würde Versprechen 1 („Nichts geht verloren“) bei gleichzeitiger Bearbeitung sichern – bewusst H2.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H2; nur bei nachgewiesenem Bedarf; Guardrail 6).
Abhängigkeit: [Kanonisches Dokumentformat](2026-12-18-document-format-search-mcp-knowledge.md),
[Block-Editor](2026-12-18-block-editor-canonical-docs.md),
[Event-Envelopes & Outbox](2026-12-18-event-envelopes-outbox.md),
[Workspace- & Policy](2026-12-18-workspace-policy-foundation.md),
[Doku im Fluss](2026-12-18-docs-in-flow.md).

## Problem

- Autosave + `expectedRevision` verhindert stilles Überschreiben, aber zwei
  Personen, die dieselbe Seite bearbeiten, erzeugen Konflikte und manuelles
  Nachziehen.
- Es gibt keine Presence („wer ist hier“), kein Live-Sehen von Änderungen und
  keine WebSocket-/CRDT-Grundlage; SSE bleibt grobes Refetch-Signal.
- Gleichzeitige Blockbearbeitung (Kommentare, Verschieben, AI-Drafts) braucht
  stabile Block-IDs und Event-Envelopes.

## Ziel

Schrittweise Echtzeit-Zusammenarbeit: zuerst Live-Presence/Invaliderung, dann
konfliktfreie gemeinsame Bearbeitung von Dokumenten auf Block-/CRDT-Basis, mit
Policy-Durchsetzung, Reconnect und Audit.

## Entscheidungen (Vorschlag)

1. **Transport:** authentifizierter WebSocket (oder SSE + POST-Fallback) für
   Presence/Updates; bestehende REST-Persistenz bleibt für Snapshots/Revisionen.
2. **Yjs/CRDT als Kollaborationsschicht** für den Dokument-AST: Mapping
   zwischen stabilen Block-IDs und CRDT-Struktur; Server autoritativ für
   Persistenz, Client konvergiert bei Offline/Reconnect.
3. **Berechtigungen live:** Verbindungen prüfen Policy bei Join; Rechteentzug/
   Session-Revoke trennt Verbindung/Read-only sofort; Updates ohne Schreibrecht
   werden verworfen.
4. **Phasen:**
   - Phase A: Presence + Live-Invalidierung (andere Clients sehen „X bearbeitet“
     und aktualisierte Inhalte, Konfliktdialog bleibt).
   - Phase B: gemeinsames Editieren von Dokumentblöcken via CRDT, Snapshots/
     Revisionen in bestehende Historie, Undo pro User, Awareness/Cursor.
   - Phase C: Block-Kommentare/AI-Drafts live, optional Chat/Channels.
5. **Persistenz:** CRDT-Updates werden gebündelt/geprüft in `content_doc` +
   Revisionen gespeichert; Server bleibt kanonische Quelle, keine reine
   Peer-to-Peer-Wahrheit. Server-Validierung/Normalisierung bleibt Pflicht.
6. **Limits/Robustheit:** Raumgrößen, Update-Rate, Backpressure, Reconnect,
   Offline-Queue, Konflikt-/Fehleranzeige; keine Datenverluste bei Verbindungs-
   abbruch.
7. **Kein eigener Chat/Video** in diesem Ticket.

## API / Protokoll

- WebSocket-Endpoint (z. B. `/ws` mit Session-Cookie/Auth, Subprotocol);
  Join/Leave-Räume pro Dokument (`pageId`) mit Policy-Check.
- Nachrichten: `awareness` (Cursor/Auswahl), `sync` (Yjs-State-Vektor/
  Update), `page-event` (Revision/Block-Kommentar-Hinweis), `error`.
- REST bleibt: Snapshot speichern/lesen, Revisionen/Restore; WebSocket-Updates
  erzeugen Revisionen gemäß Historie-Policy (Debounce/Snapshot).
- MCP/Agenten schreiben weiter über REST; ihre Änderungen erscheinen als
  Live-Update/Revision.

## UI

- Präsenz-Avatare/Cursor im Editor, „X bearbeitet gerade“, sanfte Live-
  Aktualisierung ohne Fokusverlust.
- Konflikt-/Offline-Banner, „Wieder verbunden“, Synchronisationsstatus.
- Read-only/Viewer sehen Live-Text, aber keine Editier-/Cursor-Steuerung.
- Undo/Redo bleibt lokal pro Nutzer; Block-Links/Kommentare stabil.

## Tests

- Unit: CRDT↔AST-Mapping, stabile Block-IDs über Updates, Merge konkurrierender
  Edits, Snapshot-Äquivalenz.
- Integration/API: Join-Rechte, Rechteentzug, Session-Revoke, Update-Validierung,
  Revision-Erzeugung, Reconnect/Offline-Queue.
- Zwei-Browser-E2E (Playwright): gleichzeitiges Tippen/Verschieben, Presence,
  Reconnect, Viewer read-only, kein Inhaltsverlust; Last-/Rate-Limit-Test.
- Audit/Events: Live-Snapshots erzeugen Revisionen mit Actor; AI/REST-Writes
  kollidieren nicht mit CRDT-Stand.

## Nicht-Ziele

- Vollständiges Chat-/Channel-System (eigenes Ticket).
- Echtzeit für Tasks/Days in Phase 1 (Dokumente zuerst).
- Peer-to-Peer ohne Server, End-to-End-Verschlüsselung.
- Server-loses Offline-Editing über längere Zeit ohne Konflikthinweis.

## Akzeptanzkriterien

- [ ] Presence und Live-Invalidierung funktionieren policy-konform.
- [ ] Gemeinsames Bearbeiten konvergiert ohne Datenverlust und erzeugt
      nachvollziehbare Revisionen.
- [ ] Rechteentzug/Viewer/Reconnect sind sicher und getestet.
- [ ] REST/MCP bleiben kompatibel und kanonisch.
